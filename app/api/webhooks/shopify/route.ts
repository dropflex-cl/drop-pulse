import { NextResponse, type NextRequest } from "next/server";
import { isShopifyDomain, revokeShopifyConnection, verifyShopifyWebhook } from "@/lib/integrations/shopify";

export async function POST(request: NextRequest) {
  const raw = Buffer.from(await request.arrayBuffer());
  if (!verifyShopifyWebhook(raw, request.headers.get("x-shopify-hmac-sha256"))) {
    return new NextResponse(null, { status: 401 });
  }

  const topic = request.headers.get("x-shopify-topic");
  if (topic !== "app/uninstalled" && topic !== "shop/redact") {
    // El onboarding no recopila datos de clientes.
    return new NextResponse(null, { status: 204 });
  }

  const body = JSON.parse(raw.toString("utf8"));
  const bodyShop = body?.shop_domain ?? body?.myshopify_domain;
  const shop = request.headers.get("x-shopify-shop-domain");
  const shopId = String(topic === "shop/redact" ? body?.shop_id : body?.id);
  if (!isShopifyDomain(shop) || (bodyShop && bodyShop !== shop) || !/^\d+$/.test(shopId)) {
    return new NextResponse(null, { status: 400 });
  }

  const at = request.headers.get("x-shopify-triggered-at");
  const eventAt = at && Number.isFinite(Date.parse(at)) ? new Date(at).toISOString() : null;
  try {
    await revokeShopifyConnection(shop, `gid://shopify/Shop/${shopId}`, topic === "shop/redact", eventAt);
  } catch (error) {
    console.error("Procesar webhook Shopify", error instanceof Error ? error.message : "Error desconocido");
    return new NextResponse(null, { status: 500 });
  }
  return new NextResponse(null, { status: 204 });
}
