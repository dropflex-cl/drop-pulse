import { Suspense } from "react";
import { ConnectionLoading } from "@/components/connection-header";
import { ArrowRight } from "lucide-react";
import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ShopifyForm } from "@/components/onboarding/shopify-form";
import { OnboardingStep } from "@/components/onboarding/step";
import { Button } from "@/components/ui/button";
import { FormAlert } from "@/components/ui/form-alert";
import { ConnectionError, connectionMessage, connectionMessages } from "@/lib/integrations/errors";
import { PENDING_SHOP_COOKIE } from "@/lib/integrations/oauth-state";
import { sessionUserId } from "@/lib/integrations/session";
import { isShopifyDomain, refreshShopifyConnection } from "@/lib/integrations/shopify";
import { isExpired, shopifyConnection, shopifyIsConnected } from "@/lib/integrations/store";

export default function ShopifyPage({ searchParams }: PageProps<"/onboarding/shopify">) {
  return (
    <Suspense fallback={<ConnectionLoading />}>
      <ShopifyStep searchParams={searchParams} />
    </Suspense>
  );
}

async function ShopifyStep({ searchParams }: Pick<PageProps<"/onboarding/shopify">, "searchParams">) {
  const userId = await sessionUserId();
  if (!userId) redirect("/auth/login");

  const [shop, query, jar] = await Promise.all([shopifyConnection(userId), searchParams, cookies()]);
  const pendingShop = jar.get(PENDING_SHOP_COOKIE)?.value;
  const suggestedShop = isShopifyDomain(pendingShop) ? pendingShop : shop?.shop_domain;
  let connected = shopifyIsConnected(shop) && (!suggestedShop || suggestedShop === shop?.shop_domain);
  let error: string | undefined = connectionMessage(query.error);

  if (connected && shop && isExpired(shop.token_expires_at, 30_000)) {
    try {
      await refreshShopifyConnection(userId, shop.shop_domain);
    } catch (failure) {
      if (failure instanceof ConnectionError && ["expired", "permissions"].includes(failure.code)) {
        connected = false;
        error = failure.message;
      } else if (!(failure instanceof ConnectionError && failure.code === "busy")) {
        error = connectionMessages.unavailable;
      }
    }
  }

  return (
    <OnboardingStep
      step={1}
      title={connected ? "Tienda conectada" : "Conecta tu tienda"}
      description={connected ? "Ya puedes continuar con Meta Ads." : "Autoriza a DropFlex para vincular tu tienda de Shopify."}
    >
      <FormAlert>{error}</FormAlert>
      {connected && shop ? (
        <div className="space-y-4">
          <div className="rounded-lg border p-3 text-sm">
            <p className="font-medium">{shop.shop_name}</p>
            <p className="mt-0.5 break-words text-muted-foreground">{shop.shop_domain}</p>
          </div>
          <Button asChild className="h-10 w-full">
            <Link href="/onboarding/meta">Continuar a Meta Ads <ArrowRight aria-hidden="true" /></Link>
          </Button>
        </div>
      ) : <ShopifyForm suggestedShop={suggestedShop} />}
    </OnboardingStep>
  );
}
