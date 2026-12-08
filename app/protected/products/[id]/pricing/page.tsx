import { Suspense } from "react";
import { ProductPricingForm } from "@/components/products/product-pricing-form";
import { FormAlert } from "@/components/ui/form-alert";
import { readSavedPricing } from "@/lib/products/pricing";
import { readWorkspaceProduct } from "@/lib/products/workspace";

export const metadata = { title: "Precio y packs · DropFlex" };

export default function ProductPricingPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<p role="status" className="text-sm text-muted-foreground">Cargando precio y packs…</p>}>
      <ProductPricing params={params} />
    </Suspense>
  );
}

async function ProductPricing({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { product } = await readWorkspaceProduct(id);
  if (!product) return <FormAlert>No se pudo cargar el precio del producto. Recarga la página.</FormAlert>;

  return (
    <section className="space-y-5" aria-labelledby="pricing-title">
      <div>
        <h1 id="pricing-title" className="text-2xl font-semibold tracking-tight">Precio y packs</h1>
        <p className="mt-1 text-sm text-muted-foreground">Precios en {product.currency}</p>
      </div>
      <ProductPricingForm
        productId={id}
        currency={product.currency}
        updatedAt={product.updated_at}
        savedPlan={readSavedPricing(product.pricing, product.currency)}
      />
    </section>
  );
}
