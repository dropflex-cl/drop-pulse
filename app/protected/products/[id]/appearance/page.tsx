import { Suspense } from "react";
import { ProductAccentForm } from "@/components/products/product-accent-form";
import { FormAlert } from "@/components/ui/form-alert";
import { readWorkspaceProduct } from "@/lib/products/workspace";
import { defaultAccent, normalizeHex } from "@/lib/shopify/shrine/palette.mjs";

export const metadata = { title: "Apariencia · DropFlex" };

export default function ProductAppearancePage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<p role="status" className="text-sm text-muted-foreground">Cargando apariencia…</p>}>
      <Appearance params={params} />
    </Suspense>
  );
}

async function Appearance({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { product } = await readWorkspaceProduct(id);
  if (!product) return <FormAlert>No se pudo cargar el producto.</FormAlert>;

  const tokens = product.appearance?.color_tokens;
  const accent = normalizeHex(tokens?.brand) ?? defaultAccent;
  const secondary = normalizeHex(tokens?.secondary);
  return (
    <section aria-labelledby="appearance-title" className="space-y-5">
      <h1 id="appearance-title" className="text-2xl font-semibold tracking-tight">Apariencia</h1>
      <ProductAccentForm key={id} id={id} accent={accent} secondary={secondary} updatedAt={product.updated_at} />
    </section>
  );
}
