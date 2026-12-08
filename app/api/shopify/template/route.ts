import { NextResponse } from "next/server";
import { z } from "zod";
import { appOrigin } from "@/lib/integrations/env";
import { ConnectionError } from "@/lib/integrations/errors";
import { sessionUserId } from "@/lib/integrations/session";
import { isShopifyDomain, shopifyAuthorizeUrl } from "@/lib/integrations/shopify";
import { pushShopifyTemplate, shopifyTemplateStatus, TemplateSyncError } from "@/lib/integrations/shopify-template";
import { shopifyConnection, shopifyIsConnected } from "@/lib/integrations/store";

export const maxDuration = 65;

const requestBody = z.discriminatedUnion("action", [
  z.object({ action: z.literal("authorize") }),
  z.object({
    action: z.literal("push"),
    shop: z.string().refine(isShopifyDomain),
    themeId: z.string().regex(/^gid:\/\/shopify\/OnlineStoreTheme\/\d+$/),
    role: z.enum(["MAIN", "UNPUBLISHED"]),
    version: z.string().regex(/^[a-f0-9]{64}$/),
  }),
]);

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

function failed(error: unknown, message: string) {
  if (error instanceof TemplateSyncError) return json({ error: error.message }, 409);
  if (error instanceof ConnectionError && error.code !== "unavailable") return json({ error: error.message }, 409);
  console.error("Sincronización del template Shopify", error instanceof Error ? error.name : "Error desconocido");
  return json({ error: message }, 503);
}

export async function GET() {
  try {
    const userId = await sessionUserId();
    return json(userId ? await shopifyTemplateStatus(userId) : { kind: "none" });
  } catch (error) {
    return failed(error, "No pudimos comprobar la versión en Shopify.");
  }
}

export async function POST(request: Request) {
  try {
    if (request.headers.get("origin") !== appOrigin()) return json({ error: "Solicitud no válida." }, 403);
    const userId = await sessionUserId();
    if (!userId) return json({ error: "Vuelve a iniciar sesión en DropFlex." }, 401);
    const parsed = requestBody.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return json({ error: "Solicitud no válida." }, 400);

    if (parsed.data.action === "authorize") {
      const shop = await shopifyConnection(userId);
      if (!shop || !shopifyIsConnected(shop)) throw new ConnectionError("expired");
      const url = await shopifyAuthorizeUrl(userId, shop.shop_domain, "/protected");
      return json({ url });
    }

    return json(await pushShopifyTemplate(userId, parsed.data));
  } catch (error) {
    return failed(error, "No pudimos confirmar el envío a Shopify. Comprueba el estado antes de reintentar.");
  }
}
