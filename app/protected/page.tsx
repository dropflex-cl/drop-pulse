import { Suspense } from "react";
import { redirect } from "next/navigation";
import { ConnectionLoading } from "@/components/connection-header";
import { ProductIndex } from "@/components/products/product-index";
import { sessionUserId } from "@/lib/integrations/session";
import { metaConnection, metaIsAuthorized, shopifyConnection, shopifyIsConnected } from "@/lib/integrations/store";

export default function ProtectedPage() {
  return (
    <Suspense fallback={<ConnectionLoading />}>
      <Products />
    </Suspense>
  );
}

async function Products() {
  const userId = await sessionUserId();
  if (!userId) redirect("/auth/login");

  const [shop, meta] = await Promise.all([shopifyConnection(userId), metaConnection(userId)]);
  if (!shop || !shopifyIsConnected(shop)) redirect("/onboarding/shopify");
  if (!metaIsAuthorized(meta) || meta?.status !== "connected") redirect("/onboarding/meta");

  return <ProductIndex shopName={shop.shop_name} />;
}
