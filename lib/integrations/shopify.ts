import "server-only";

import { createHmac, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { shopifyEnv } from "./env";
import { ConnectionError } from "./errors";
import { beginOAuth, safeEqual } from "./oauth-state";
import { databaseError, integrationAdmin, integrationToken, isExpired, shopifyConnection, shopifyIsConnected } from "./store";

const SHOP_HANDLE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const SHOP_DOMAIN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.myshopify\.com$/;
const SHOPIFY_SCOPES = ["read_products"];
const SHOPIFY_THEME_SCOPES = ["read_themes", "write_themes"];
const SHOPIFY_PRODUCT_SCOPES = ["write_products", "write_files", "write_inventory"];

export function hasShopifyProductPermissions(scopes: string[]) {
  return SHOPIFY_PRODUCT_SCOPES.every((scope) => scopes.includes(scope));
}
const TIMEOUT = 15_000;

export function hasShopifyThemePermissions(scopes: string[]) {
  return scopes.includes("write_themes");
}

export function isShopifyDomain(shop: string | null | undefined): shop is string {
  return typeof shop === "string" && SHOP_DOMAIN.test(shop);
}

export function normalizeShopifyDomain(input: string): string | null {
  const raw = input.trim().toLowerCase();
  if (SHOP_HANDLE.test(raw)) return `${raw}.myshopify.com`;
  try {
    const url = new URL(raw.includes("://") ? raw : `https://${raw}`);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.port) return null;
    return isShopifyDomain(url.hostname) ? url.hostname : null;
  } catch {
    return null;
  }
}

export function verifyShopifyQuery(params: URLSearchParams): boolean {
  const hmac = params.get("hmac");
  const timestamp = Number(params.get("timestamp"));
  const entries = [...params.entries()].filter(([key]) => key !== "hmac");
  const uniqueKeys = new Set(params.keys());
  if (
    !hmac || uniqueKeys.size !== params.size ||
    !Number.isInteger(timestamp) || Math.abs(Date.now() / 1000 - timestamp) > 600
  ) return false;

  entries.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  const message = entries.map(([key, value]) => `${key}=${value}`).join("&");
  const expected = createHmac("sha256", shopifyEnv().secret).update(message).digest("hex");
  return safeEqual(expected, hmac);
}

export function verifyShopifyWebhook(body: Buffer, signature: string | null) {
  const expected = createHmac("sha256", shopifyEnv().secret).update(body).digest("base64");
  return signature !== null && safeEqual(expected, signature);
}

export async function shopifyAuthorizeUrl(userId: string, shop: string, returnTo?: "/protected") {
  const { clientId, redirectUri } = shopifyEnv();
  const url = new URL(`https://${shop}/admin/oauth/authorize`);
  url.search = new URLSearchParams({
    client_id: clientId,
    scope: [...SHOPIFY_SCOPES, ...SHOPIFY_THEME_SCOPES, ...SHOPIFY_PRODUCT_SCOPES].join(","),
    redirect_uri: redirectUri,
    state: await beginOAuth("shopify", userId, returnTo),
  }).toString();
  return url.toString();
}

type ShopifyToken = {
  access: string;
  refresh: string;
  scopes: string[];
  expiresAt: string;
  refreshExpiresAt: string;
};

function expiry(seconds: unknown) {
  return typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0
    ? new Date(Date.now() + seconds * 1000).toISOString()
    : null;
}

async function shopifyTokenRequest(shop: string, grant: Record<string, string | number>): Promise<ShopifyToken> {
  const { clientId, secret } = shopifyEnv();
  const response = await fetch(`https://${shop}/admin/oauth/access_token`, {
    method: "POST",
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT),
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ client_id: clientId, client_secret: secret, ...grant }),
  });
  if (!response.ok) {
    throw new ConnectionError([400, 401, 403].includes(response.status) ? "expired" : "unavailable");
  }
  const token = await response.json();
  const expiresAt = expiry(token.expires_in);
  const refreshExpiresAt = expiry(token.refresh_token_expires_in);
  if (!token.access_token || !token.refresh_token || !expiresAt || !refreshExpiresAt) {
    throw new ConnectionError("unavailable");
  }
  const scopes = typeof token.scope === "string" ? token.scope.split(",").map((scope: string) => scope.trim()) : [];
  if (!SHOPIFY_SCOPES.every((scope) => scopes.includes(scope) || scopes.includes(scope.replace(/^read_/, "write_")))) {
    throw new ConnectionError("permissions");
  }
  return { access: token.access_token, refresh: token.refresh_token, scopes, expiresAt, refreshExpiresAt };
}

type ShopifyResponse<T> = {
  data?: T;
  errors?: { extensions?: { code?: string } }[];
  extensions?: { cost?: {
    requestedQueryCost?: number;
    throttleStatus?: { currentlyAvailable: number; restoreRate: number };
  } };
};

export async function shopifyQuery<T>(
  shop: string, token: string, query: string, variables: Record<string, unknown> = {}, deadline?: AbortSignal,
  { retryServerErrors = true }: { retryServerErrors?: boolean } = {},
) {
  if (!isShopifyDomain(shop)) throw new ConnectionError("unavailable");
  const url = `https://${shop}/admin/api/${shopifyEnv().version}/graphql.json`;
  for (let attempt = 0; ; attempt++) {
    const timeout = AbortSignal.timeout(TIMEOUT);
    const response = await fetch(url, {
      method: "POST",
      redirect: "error",
      cache: "no-store",
      signal: deadline ? AbortSignal.any([deadline, timeout]) : timeout,
      headers: { "X-Shopify-Access-Token": token, "Content-Type": "application/json" },
      body: JSON.stringify({ query, variables }),
    });
    const body: ShopifyResponse<T> | null = response.ok ? await response.json() : null;
    const throttled = response.status === 429 || body?.errors?.some(({ extensions }) => extensions?.code === "THROTTLED");
    if ((throttled || (retryServerErrors && response.status >= 500)) && attempt < 2) {
      const { requestedQueryCost = 0, throttleStatus } = body?.extensions?.cost ?? {};
      const bucketDelay = throttleStatus?.restoreRate
        ? (requestedQueryCost - throttleStatus.currentlyAvailable) / throttleStatus.restoreRate
        : 0;
      const retryAfter = Number(response.headers.get("Retry-After")) || 0;
      await delay(Math.min(5000, Math.max(500 * 2 ** attempt, 1000 * Math.max(bucketDelay, retryAfter))), undefined, { signal: deadline });
      continue;
    }
    if (!response.ok || body?.errors?.length || !body?.data) throw new ConnectionError("unavailable");
    return body.data;
  }
}

async function loadShop(shop: string, accessToken: string) {
  const { shop: info } = await shopifyQuery<{ shop: { id: string; name: string; currencyCode: string } }>(
    shop, accessToken, "{ shop { id name currencyCode } }",
  );
  if (!info?.id || !info?.name || !/^[A-Z]{3}$/.test(info.currencyCode)) {
    throw new ConnectionError("unavailable");
  }
  return { shop_gid: info.id, shop_name: info.name, currency: info.currencyCode };
}

export async function withShopifyLease<T>(userId: string, shop: string, run: (lease: string) => Promise<T>): Promise<T> {
  const db = integrationAdmin();
  const lease = randomUUID();
  const { data, error } = await db.rpc("acquire_shopify_lease", { p_user_id: userId, p_shop: shop, p_lease: lease });
  if (error) databaseError("Reservar autorización Shopify", error);
  if (data !== "acquired") throw new ConnectionError(data === "shop_taken" ? "shop_taken" : "busy");
  try {
    return await run(lease);
  } finally {
    const { error } = await db.from("shopify_token_leases").delete().eq("user_id", userId).eq("lease_id", lease);
    if (error) console.error("Liberar autorización Shopify", error.code);
  }
}

async function saveShopifyToken(
  userId: string,
  lease: string,
  shop: string,
  token: ShopifyToken,
  info?: Awaited<ReturnType<typeof loadShop>>,
) {
  const { data, error } = await integrationAdmin().rpc("save_shopify_connection", {
    p_user_id: userId,
    p_lease: lease,
    p_connection: {
      shop_domain: shop,
      scopes: token.scopes,
      token_expires_at: token.expiresAt,
      refresh_token_expires_at: token.refreshExpiresAt,
      ...info,
    },
    p_token: token.access,
    p_refresh_token: token.refresh,
    p_is_refresh: !info,
  });
  if (error) databaseError("Guardar conexión Shopify", error);
  if (!data) throw new ConnectionError("expired");
}

export function connectShopify(userId: string, shop: string, code: string) {
  return withShopifyLease(userId, shop, async (lease) => {
    const token = await shopifyTokenRequest(shop, { code, expiring: 1 });
    const info = await loadShop(shop, token.access);
    await saveShopifyToken(userId, lease, shop, token, info);
  });
}

export async function refreshShopifyConnection(userId: string, shop: string) {
  return withShopifyLease(userId, shop, async (lease) => {
    const current = await shopifyConnection(userId);
    if (current?.shop_domain !== shop || !shopifyIsConnected(current)) throw new ConnectionError("expired");
    if (!isExpired(current.token_expires_at, 30_000)) return;
    let token: ShopifyToken;
    try {
      const refresh = await integrationToken("shopify_refresh", userId);
      if (!refresh) throw new ConnectionError("expired");
      token = await shopifyTokenRequest(shop, { grant_type: "refresh_token", refresh_token: refresh });
    } catch (error) {
      if (error instanceof ConnectionError && (error.code === "expired" || error.code === "permissions")) {
        await revokeShopifyConnection(shop, current.shop_gid, false, null, lease);
      }
      throw error;
    }
    await saveShopifyToken(userId, lease, shop, token);
  });
}

export async function revokeShopifyConnection(shop: string, shopGid: string, redact: boolean, eventAt: string | null, lease: string | null = null) {
  const { error } = await integrationAdmin().rpc("revoke_shopify_connection", {
    p_shop: shop,
    p_shop_gid: shopGid,
    p_redact: redact,
    p_event_at: eventAt,
    p_lease: lease,
  });
  if (error) databaseError("Revocar conexión Shopify", error);
}
