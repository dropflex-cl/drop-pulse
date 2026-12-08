import { NextResponse, type NextRequest } from "next/server";
import { appOrigin, IntegrationConfigError } from "@/lib/integrations/env";
import { ConnectionError, type ConnectionErrorCode } from "@/lib/integrations/errors";
import { connectMeta } from "@/lib/integrations/meta";
import { finishOAuth } from "@/lib/integrations/oauth-state";
import { sessionUserId } from "@/lib/integrations/session";
import { connectShopify, isShopifyDomain, verifyShopifyQuery } from "@/lib/integrations/shopify";
import { shopifyConnection, shopifyIsConnected } from "@/lib/integrations/store";

export async function GET(request: NextRequest, context: RouteContext<"/api/onboarding/[provider]/callback">) {
  const { provider } = await context.params;
  if (provider !== "shopify" && provider !== "meta") return new NextResponse(null, { status: 404 });

  let origin: string;
  try {
    origin = appOrigin();
  } catch {
    return new NextResponse("Falta configurar APP_URL en DropFlex.", { status: 503 });
  }

  const go = (path: string) => NextResponse.redirect(new URL(path, origin), {
    headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  });
  const fail = (error: ConnectionErrorCode) => go(`/onboarding/${provider}?error=${error}`);
  const userId = await sessionUserId();
  if (!userId) return go("/auth/login");

  const params = request.nextUrl.searchParams;
  try {
    const code = params.get("code");
    const shop = params.get("shop");
    if (provider === "shopify" && code && (!isShopifyDomain(shop) || !verifyShopifyQuery(params))) {
      return fail("expired");
    }

    const state = await finishOAuth(params.get("state"), provider, userId);
    if (!state) return fail("expired");
    if (params.has("error") || !code) return fail("denied");

    if (provider === "shopify" && isShopifyDomain(shop)) {
      // Shopify puede devolver el dominio canónico de una tienda abierta por un alias.
      await connectShopify(userId, shop, code);
      if (state.returnTo === "/protected") return go("/protected");
    } else if (provider === "meta") {
      if (!shopifyIsConnected(await shopifyConnection(userId))) return go("/onboarding/shopify");
      await connectMeta(userId, code);
    }
    return go("/onboarding/meta");
  } catch (error) {
    if (error instanceof ConnectionError) return fail(error.code);
    if (error instanceof IntegrationConfigError) {
      console.error(error.message);
      return fail("configuration");
    }
    console.error(`Error en el callback de ${provider}`, error instanceof Error ? error.name : "Error desconocido");
    return fail("unavailable");
  }
}
