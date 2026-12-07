import { Suspense } from "react";
import { ConnectionLoading } from "@/components/connection-header";
import { CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { sessionUserId } from "@/lib/integrations/session";
import { metaConnection, metaIsAuthorized, shopifyConnection, shopifyIsConnected } from "@/lib/integrations/store";

export default function ProtectedPage() {
  return (
    <Suspense fallback={<ConnectionLoading />}>
      <Connections />
    </Suspense>
  );
}

async function Connections() {
  const userId = await sessionUserId();
  if (!userId) redirect("/auth/login");

  const [shop, meta] = await Promise.all([shopifyConnection(userId), metaConnection(userId)]);
  if (!shopifyIsConnected(shop)) redirect("/onboarding/shopify");
  if (!metaIsAuthorized(meta) || meta?.status !== "connected") redirect("/onboarding/meta");

  return (
    <section className="max-w-xl">
      <h1 className="text-3xl font-semibold tracking-tight">Tus conexiones</h1>
      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader className="flex-row items-center gap-2 space-y-0">
            <CheckCircle2 aria-hidden="true" className="size-4" />
            <h2 className="font-semibold">Shopify</h2>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="break-words text-sm text-muted-foreground">{shop?.shop_name}</p>
            <Button variant="outline" size="sm" asChild>
              <Link href="/onboarding/shopify">Ver tienda</Link>
            </Button>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex-row items-center gap-2 space-y-0">
            <CheckCircle2 aria-hidden="true" className="size-4" />
            <h2 className="font-semibold">Meta Ads</h2>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="break-words text-sm text-muted-foreground">{meta.ad_account_name}</p>
            <Button variant="outline" size="sm" asChild>
              <Link href="/onboarding/meta">Ver activos</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    </section>
  );
}
