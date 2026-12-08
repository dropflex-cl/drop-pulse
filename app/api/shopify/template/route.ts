import { SignJWT, jwtVerify } from "jose";
import { setTimeout as delay } from "node:timers/promises";
import { after, NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { appOrigin, oauthStateSecret } from "@/lib/integrations/env";
import { ConnectionError } from "@/lib/integrations/errors";
import { oauthCookieOptions } from "@/lib/integrations/oauth-state";
import { sessionUserId } from "@/lib/integrations/session";
import { isShopifyDomain, shopifyAuthorizeUrl } from "@/lib/integrations/shopify";
import {
  installShopifyTheme, MAX_THEME_ZIP_BYTES, publishShopifyTheme, pushShopifyTemplate, shopifyTemplateStatus,
  TemplateSyncError, ThemePublicationStopped, type ThemePublication,
} from "@/lib/integrations/shopify-template";
import { shopifyConnection, shopifyIsConnected } from "@/lib/integrations/store";

export const maxDuration = 300;

const publicationCookie = "df_shopify_theme_publication";
const publicationAudience = "dropflex-shopify-theme-publication";
const publicationTtl = 30 * 60;
const themeId = z.string().regex(/^gid:\/\/shopify\/OnlineStoreTheme\/\d+$/);
const shop = z.string().refine(isShopifyDomain);
const version = z.string().regex(/^[a-f0-9]{64}$/);
const publication = z.object({ shop, themeId, activeThemeId: themeId.nullable() });
const requestBody = z.discriminatedUnion("action", [
  z.object({ action: z.literal("authorize") }),
  z.object({ action: z.literal("finish") }),
  publication.extend({ action: z.literal("publish"), version }),
  z.object({
    action: z.literal("push"),
    shop,
    themeId,
    role: z.enum(["MAIN", "UNPUBLISHED"]),
    version,
  }),
]);

async function readPublication(request: NextRequest, userId: string) {
  const cookie = request.cookies.get(publicationCookie)?.value;
  if (!cookie) return null;
  const key = new TextEncoder().encode(oauthStateSecret());
  try {
    const { payload } = await jwtVerify(cookie, key, {
      algorithms: ["HS256"], audience: publicationAudience, subject: userId,
    });
    return publication.parse(payload);
  } catch {
    return null;
  }
}

function setPublicationCookie(response: NextResponse, value: string, maxAge: number) {
  response.cookies.set(publicationCookie, value, {
    ...oauthCookieOptions(maxAge), sameSite: "strict", path: "/api/shopify/template",
  });
  return response;
}

async function schedulePublication(userId: string, intent: ThemePublication, startedAt: number) {
  const key = new TextEncoder().encode(oauthStateSecret());
  const token = await new SignJWT(intent)
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setAudience(publicationAudience)
    .setExpirationTime(Math.floor(Date.now() / 1000) + publicationTtl)
    .sign(key);
  // Leave enough time for a complete sync within the platform's request budget.
  after(async () => {
    const stopAt = startedAt + 235_000;
    while (Date.now() < stopAt) {
      await delay(4_000);
      try {
        const result = await publishShopifyTheme(userId, intent);
        if (result.kind === "current") return;
      } catch (error) {
        if (error instanceof ConnectionError && error.code === "busy") continue;
        return;
      }
    }
  });
  return setPublicationCookie(json({ kind: "publishing" }, 202), token, publicationTtl);
}

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

function failed(error: unknown, message: string) {
  if (error instanceof TemplateSyncError) return json({ error: error.message }, 409);
  if (error instanceof ConnectionError && error.code !== "unavailable") return json({ error: error.message }, 409);
  console.error("Sincronización del template Shopify", error instanceof Error ? error.name : "Error desconocido");
  return json({ error: message }, 503);
}

export async function GET(request: NextRequest) {
  try {
    const userId = await sessionUserId();
    if (!userId) return json({ kind: "none" });
    if (await readPublication(request, userId)) return json({ kind: "publishing" });
    return json(await shopifyTemplateStatus(userId));
  } catch (error) {
    return failed(error, "No pudimos comprobar la versión en Shopify.");
  }
}

export async function POST(request: NextRequest) {
  const startedAt = Date.now();
  try {
    if (request.headers.get("origin") !== appOrigin()) return json({ error: "Solicitud no válida." }, 403);
    const userId = await sessionUserId();
    if (!userId) return json({ error: "Vuelve a iniciar sesión en DropFlex." }, 401);
    if (request.headers.get("content-type")?.startsWith("multipart/form-data")) {
      if (await readPublication(request, userId)) return json({ kind: "publishing" }, 202);
      if (Number(request.headers.get("content-length")) > MAX_THEME_ZIP_BYTES + 100_000) {
        return json({ error: "Selecciona un ZIP de hasta 4 MB." }, 413);
      }
      const form = await request.formData().catch(() => null);
      const archive = form?.get("archive");
      const target = publication.omit({ themeId: true }).safeParse({
        shop: form?.get("shop"), activeThemeId: form?.get("activeThemeId") || null,
      });
      if (!(archive instanceof File) || !target.success) return json({ error: "Selecciona el ZIP de ShrineEnry." }, 400);
      const intent = await installShopifyTheme(userId, target.data.shop, target.data.activeThemeId, archive);
      return await schedulePublication(userId, intent, startedAt);
    }

    const parsed = requestBody.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return json({ error: "Solicitud no válida." }, 400);

    if (parsed.data.action === "authorize") {
      const shop = await shopifyConnection(userId);
      if (!shop || !shopifyIsConnected(shop)) throw new ConnectionError("expired");
      const url = await shopifyAuthorizeUrl(userId, shop.shop_domain, "/protected");
      return json({ url });
    }

    if (parsed.data.action === "publish") {
      const result = await publishShopifyTheme(userId, parsed.data, parsed.data.version);
      if (result.kind === "publishing") return await schedulePublication(userId, publication.parse(parsed.data), startedAt);
      return json(result);
    }

    if (parsed.data.action === "finish") {
      const intent = await readPublication(request, userId);
      if (!intent) return setPublicationCookie(json(await shopifyTemplateStatus(userId)), "", 0);
      try {
        const result = await publishShopifyTheme(userId, intent);
        if (result.kind === "publishing") return json(result, 202);
        return setPublicationCookie(json(result), "", 0);
      } catch (error) {
        if (error instanceof ConnectionError && error.code === "busy") return json({ kind: "publishing" }, 202);
        if (error instanceof ThemePublicationStopped) return setPublicationCookie(failed(error, ""), "", 0);
        throw error;
      }
    }

    return json(await pushShopifyTemplate(userId, parsed.data));
  } catch (error) {
    return failed(error, "No pudimos confirmar el envío a Shopify. Comprueba el estado antes de reintentar.");
  }
}
