import { Suspense } from "react";
import { ConnectionLoading } from "@/components/connection-header";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { MetaAssetsForm, MetaAuthorizeForm } from "@/components/onboarding/meta-form";
import { OnboardingStep } from "@/components/onboarding/step";
import { Button } from "@/components/ui/button";
import { FormAlert } from "@/components/ui/form-alert";
import { ConnectionError, connectionMessage, connectionMessages } from "@/lib/integrations/errors";
import { loadMetaAssets, metaAuthorization } from "@/lib/integrations/meta";
import { sessionUserId } from "@/lib/integrations/session";
import { metaConnection, metaIsAuthorized, shopifyConnection, shopifyIsConnected } from "@/lib/integrations/store";

export default function MetaPage({ searchParams }: PageProps<"/onboarding/meta">) {
  return (
    <Suspense fallback={<ConnectionLoading />}>
      <MetaStep searchParams={searchParams} />
    </Suspense>
  );
}

async function MetaStep({ searchParams }: Pick<PageProps<"/onboarding/meta">, "searchParams">) {
  const userId = await sessionUserId();
  if (!userId) redirect("/auth/login");

  const [shop, meta, query] = await Promise.all([shopifyConnection(userId), metaConnection(userId), searchParams]);
  if (!shopifyIsConnected(shop)) redirect("/onboarding/shopify");

  const authorized = metaIsAuthorized(meta);
  const connected = authorized && meta?.status === "connected";
  let error: string | undefined = connectionMessage(query.error) ?? (meta && !authorized ? connectionMessages.expired : undefined);
  let content = <MetaAuthorizeForm />;
  let title = "Conecta Meta Ads";
  let description = "Autoriza a DropFlex para elegir los activos de tu negocio.";

  if (connected) {
    title = "Meta Ads conectado";
    description = "La configuración de tus conexiones está completa.";
    content = (
      <div className="space-y-4">
        <dl className="space-y-3 rounded-lg border p-3 text-sm">
          <div>
            <dt className="text-muted-foreground">Cuenta publicitaria</dt>
            <dd className="break-words font-medium">{meta.ad_account_name}</dd>
            <dd className="break-all text-muted-foreground">ID {meta.ad_account_id}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Página de Facebook</dt>
            <dd className="break-words font-medium">{meta.page_name}</dd>
            <dd className="break-all text-muted-foreground">ID {meta.page_id}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Píxel</dt>
            <dd className="break-words font-medium">{meta.pixel_name}</dd>
            <dd className="break-all text-muted-foreground">ID {meta.pixel_id}</dd>
          </div>
        </dl>
        <Button asChild className="h-10 w-full">
          <Link href="/protected">Ir a DropFlex <ArrowRight aria-hidden="true" /></Link>
        </Button>
      </div>
    );
  } else if (authorized) {
    title = "Elige tus activos de Meta";
    description = "Vincula tu cuenta publicitaria, página y píxel.";
    try {
      const authorization = await metaAuthorization(userId);
      const { accounts, pages } = await loadMetaAssets(authorization.token);
      const preferred = accounts.find(({ currency }) => currency === shop?.currency) ?? accounts[0];

      if (!preferred || !pages.length) {
        error = !preferred
          ? "No encontramos cuentas publicitarias activas. Revisa tu acceso en Meta."
          : "No encontramos páginas de Facebook. Revisa tu acceso en Meta.";
      } else {
        content = (
          <div className="space-y-3">
            <MetaAssetsForm
              key={authorization.id}
              authorization={authorization.id}
              accounts={accounts}
              pages={pages}
              defaultAccount={preferred.id}
            />
            <MetaAuthorizeForm reconnect />
          </div>
        );
      }
    } catch (failure) {
      error = failure instanceof ConnectionError ? failure.message : connectionMessages.unavailable;
    }
  }

  return (
    <OnboardingStep step={2} title={title} description={description}>
      <FormAlert>{error}</FormAlert>
      {content}
    </OnboardingStep>
  );
}
