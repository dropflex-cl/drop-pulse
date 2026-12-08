import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { DropiProductLink } from "@/components/products/dropi-product-link";
import { ProductPricingForm } from "@/components/products/product-pricing-form";
import { Button } from "@/components/ui/button";
import { FormAlert } from "@/components/ui/form-alert";
import { sessionUserId } from "@/lib/integrations/session";
import { readSavedPricing } from "@/lib/products/pricing";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Precio y packs · DropFlex" };

export default function ProductPricingPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<p role="status" className="text-sm text-muted-foreground">Cargando precio y packs…</p>}>
      <ProductPricing params={params} />
    </Suspense>
  );
}

async function ProductPricing({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, userId] = await Promise.all([params, sessionUserId()]);
  if (!userId) redirect("/auth/login");
  if (!z.uuid().safeParse(id).success) notFound();

  const db = await createClient();
  const { data, error } = await db.from("products").select("title,currency,updated_at,pricing,dropi_product_url")
    .eq("id", id).eq("user_id", userId).maybeSingle();
  if (error) return <FormAlert>No se pudo cargar el precio del producto. Recarga la página.</FormAlert>;
  if (!data) notFound();

  return (
    <section className="mx-auto max-w-3xl space-y-5" aria-labelledby="pricing-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button asChild variant="ghost" size="sm">
          <Link href="/protected"><ArrowLeft aria-hidden="true" /> Productos</Link>
        </Button>
        <DropiProductLink url={data.dropi_product_url} title={data.title} />
      </div>
      <div>
        <h1 id="pricing-title" className="text-2xl font-semibold tracking-tight">Precio y packs</h1>
        <p className="mt-1 break-words text-sm text-muted-foreground">{data.title} · {data.currency}</p>
      </div>
      <ProductPricingForm
        productId={id}
        currency={data.currency}
        updatedAt={data.updated_at}
        savedPlan={readSavedPricing(data.pricing, data.currency)}
      />
    </section>
  );
}
