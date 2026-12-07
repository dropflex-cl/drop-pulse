import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { appOrigin, IntegrationConfigError } from "@/lib/integrations/env";
import { oauthCookieOptions, PENDING_SHOP_COOKIE } from "@/lib/integrations/oauth-state";
import { sessionUserId } from "@/lib/integrations/session";
import { isShopifyDomain, verifyShopifyQuery } from "@/lib/integrations/shopify";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const shop = params.get("shop");
  try {
    if (!isShopifyDomain(shop) || !verifyShopifyQuery(params)) {
      return new NextResponse("Solicitud de Shopify no válida.", { status: 400 });
    }
    (await cookies()).set(PENDING_SHOP_COOKIE, shop, oauthCookieOptions(24 * 60 * 60));
    const path = await sessionUserId() ? "/onboarding/shopify" : "/auth/login";
    return NextResponse.redirect(new URL(path, appOrigin()), {
      headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
    });
  } catch (error) {
    if (error instanceof IntegrationConfigError) return new NextResponse("Shopify sin configurar.", { status: 503 });
    return new NextResponse("No pudimos abrir DropFlex.", { status: 500 });
  }
}
