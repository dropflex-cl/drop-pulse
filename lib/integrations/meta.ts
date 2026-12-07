import "server-only";

import { createHash, createHmac } from "node:crypto";
import { metaEnv } from "./env";
import { ConnectionError } from "./errors";
import { beginOAuth, safeEqual } from "./oauth-state";
import { databaseError, integrationAdmin, integrationToken, metaConnection, metaIsAuthorized } from "./store";

const REQUIRED_SCOPES = ["ads_read", "ads_management", "business_management", "pages_show_list"];
const TIMEOUT = 15_000;
const GRAPH_ORIGIN = "https://graph.facebook.com";
const AUTH_CODES = new Set([102, 190, 463, 467]);
const PERMISSION_CODES = new Set([10, 200, 272, 294, 299]);

export function isMetaAccountId(value: string) {
  return /^act_\d{1,30}$/.test(value);
}

export async function metaAuthorizeUrl(userId: string) {
  const { clientId, configId, version, redirectUri } = metaEnv();
  const url = new URL(`https://www.facebook.com/${version}/dialog/oauth`);
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    state: await beginOAuth("meta", userId),
    response_type: "code",
    auth_type: "rerequest",
    ...(configId
      ? { config_id: configId, override_default_response_type: "true" }
      : { scope: REQUIRED_SCOPES.join(",") }),
  }).toString();
  return url.toString();
}

function graphUrl(path: string, params: Record<string, string>) {
  const url = new URL(`${GRAPH_ORIGIN}/${metaEnv().version}${path}`);
  url.search = new URLSearchParams(params).toString();
  return url;
}

async function graphGet<T>(url: URL, token?: string, useAppSecretProof = true): Promise<T> {
  if (url.origin !== GRAPH_ORIGIN || url.username || url.password) throw new ConnectionError("unavailable");
  const headers: HeadersInit = { Accept: "application/json" };
  if (token) {
    url.searchParams.delete("access_token");
    if (useAppSecretProof) {
      url.searchParams.set("appsecret_proof", createHmac("sha256", metaEnv().secret).update(token).digest("hex"));
    }
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(url, { headers, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(TIMEOUT) });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body || body.error) {
    const code = body?.error?.code;
    if (response.status === 401 || AUTH_CODES.has(code)) throw new ConnectionError("expired");
    if (response.status === 403 || PERMISSION_CODES.has(code)) throw new ConnectionError("permissions");
    throw new ConnectionError("unavailable");
  }
  return body as T;
}

function facebookExpiry(seconds: number | undefined) {
  return seconds && seconds > 0 ? new Date(seconds * 1000).toISOString() : null;
}

export async function connectMeta(userId: string, code: string) {
  const { clientId, secret, redirectUri } = metaEnv();
  const credentials = { client_id: clientId, client_secret: secret };
  const short = await graphGet<{ access_token?: string }>(
    graphUrl("/oauth/access_token", { ...credentials, redirect_uri: redirectUri, code }),
  );
  if (!short.access_token) throw new ConnectionError("expired");

  const long = await graphGet<{ access_token?: string }>(
    graphUrl("/oauth/access_token", { ...credentials, grant_type: "fb_exchange_token", fb_exchange_token: short.access_token }),
  );
  if (!long.access_token) throw new ConnectionError("unavailable");

  const { data: info } = await graphGet<{ data?: {
    app_id: string;
    user_id?: string;
    is_valid: boolean;
    scopes?: string[];
    expires_at?: number;
    data_access_expires_at?: number;
  } }>(graphUrl("/debug_token", { input_token: long.access_token }), `${clientId}|${secret}`, false);
  if (!info?.is_valid || info.app_id !== clientId || !info.user_id) throw new ConnectionError("expired");
  if (!REQUIRED_SCOPES.every((scope) => info.scopes?.includes(scope))) throw new ConnectionError("permissions");

  const { error } = await integrationAdmin().rpc("authorize_meta_connection", {
    p_user_id: userId,
    p_fb_user_id: info.user_id,
    p_scopes: info.scopes,
    p_expires_at: facebookExpiry(info.expires_at),
    p_data_access_expires_at: facebookExpiry(info.data_access_expires_at),
    p_token: long.access_token,
  });
  if (error) databaseError("Guardar autorización Meta", error);
}

type MetaAsset = { id: string; name: string };
type AdAccount = MetaAsset & { account_status: number; currency: string };

async function listAssets<T>(token: string, path: string, fields: string) {
  const assets: T[] = [];
  let url = graphUrl(path, { fields, limit: "100" });
  for (let page = 0; page < 20; page++) {
    const result = await graphGet<{ data: T[]; paging?: { next?: string } }>(url, token);
    if (!Array.isArray(result.data)) throw new ConnectionError("unavailable");
    assets.push(...result.data);
    if (!result.paging?.next) return assets;
    url = new URL(result.paging.next);
  }
  throw new ConnectionError("unavailable");
}

export async function metaAuthorization(userId: string) {
  const connection = await metaConnection(userId);
  if (!connection || !metaIsAuthorized(connection)) throw new ConnectionError("expired");
  const token = await integrationToken("meta", userId);
  if (!token) throw new ConnectionError("expired");
  return { id: connection.authorization_id as string, token };
}

export async function loadMetaAssets(token: string) {
  const [accounts, pages] = await Promise.all([
    listAssets<AdAccount>(token, "/me/adaccounts", "id,name,account_status,currency"),
    listAssets<MetaAsset>(token, "/me/accounts", "id,name"),
  ]);
  return {
    accounts: accounts.filter(({ id, account_status }) => isMetaAccountId(id) && account_status === 1),
    pages,
  };
}

export function loadMetaPixels(token: string, accountId: string) {
  if (!isMetaAccountId(accountId)) throw new ConnectionError("unavailable");
  return listAssets<MetaAsset>(token, `/${accountId}/adspixels`, "id,name");
}

export async function saveMetaAssets(userId: string, authorizationId: string, account: AdAccount, page: MetaAsset, pixel: MetaAsset) {
  const now = new Date().toISOString();
  const { data, error } = await integrationAdmin().from("meta_connections").update({
    status: "connected",
    ad_account_id: account.id,
    ad_account_name: account.name,
    ad_account_currency: account.currency,
    page_id: page.id,
    page_name: page.name,
    pixel_id: pixel.id,
    pixel_name: pixel.name,
    connected_at: now,
    updated_at: now,
  }).eq("user_id", userId).eq("authorization_id", authorizationId).select("user_id").maybeSingle();
  if (error) databaseError("Guardar activos Meta", error);
  if (!data) throw new ConnectionError("expired");
}

export function verifyMetaSignedRequest(raw: string | null) {
  if (!raw || raw.length > 4096) return null;
  const [signature, payload, extra] = raw.split(".");
  if (!signature || !payload || extra !== undefined) return null;
  const expected = createHmac("sha256", metaEnv().secret).update(payload).digest("base64url");
  if (!safeEqual(expected, signature.replace(/=+$/, ""))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString());
    if (data?.algorithm?.toUpperCase() !== "HMAC-SHA256" || typeof data.user_id !== "string" || !/^\d+$/.test(data.user_id)) {
      return null;
    }
    return {
      userId: data.user_id as string,
      issuedAt: facebookExpiry(data.issued_at),
      requestKey: createHash("sha256").update(payload).digest("hex"),
    };
  } catch {
    return null;
  }
}
