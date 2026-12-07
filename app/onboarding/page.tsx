import { Suspense } from "react";
import { ConnectionLoading } from "@/components/connection-header";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { PENDING_SHOP_COOKIE } from "@/lib/integrations/oauth-state";
import { sessionUserId } from "@/lib/integrations/session";
import { isShopifyDomain } from "@/lib/integrations/shopify";
import { metaConnection, metaIsAuthorized, shopifyConnection, shopifyIsConnected } from "@/lib/integrations/store";

export default function OnboardingPage() {
  return (
    <Suspense fallback={<ConnectionLoading />}>
      <OnboardingResume />
    </Suspense>
  );
}

async function OnboardingResume(): Promise<never> {
  const userId = await sessionUserId();
  if (!userId) redirect("/auth/login");

  const [jar, shop, meta] = await Promise.all([cookies(), shopifyConnection(userId), metaConnection(userId)]);
  const pendingShop = jar.get(PENDING_SHOP_COOKIE)?.value;
  if (!shopifyIsConnected(shop) || (isShopifyDomain(pendingShop) && pendingShop !== shop?.shop_domain)) {
    redirect("/onboarding/shopify");
  }
  if (!metaIsAuthorized(meta) || meta?.status !== "connected") redirect("/onboarding/meta");
  return redirect("/protected");
}
