import Link from "next/link";
import { Suspense } from "react";
import { ShopifyForm } from "@/components/onboarding/shopify-form";
import { ProductPublicationForm } from "@/components/products/product-publication-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FormAlert } from "@/components/ui/form-alert";
import { productPublicationInfo } from "@/lib/integrations/shopify-product-publication";
import { readWorkspaceProduct } from "@/lib/products/workspace";

export const metadata = { title: "Publicar en Shopify · DropFlex" };

export default function ProductPublicationPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<p role="status" className="text-sm text-muted-foreground">Consultando Shopify…</p>}>
      <Publication params={params} />
    </Suspense>
  );
}

async function Publication({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { db, product, userId } = await readWorkspaceProduct(id);
  if (!product) return <FormAlert>No se pudo cargar el producto.</FormAlert>;
  const info = await productPublicationInfo(db, userId, id).catch(() => null);
  if (!info) return <FormAlert>No se pudo cargar la ficha para Shopify.</FormAlert>;

  const issue = !info.gid ? "Este producto aún no está vinculado a una ficha de Shopify."
    : !info.shop ? "Conecta tu tienda Shopify para publicar."
      : !info.permissions ? "Vuelve a autorizar Shopify para habilitar la publicación de productos, archivos e inventario."
        : info.error;
  const admin = info.shop && info.gid ? `https://${info.shop}/admin/products/${info.gid.split("/").at(-1)}` : null;
  return (
    <section className="space-y-5" aria-labelledby="publish-title">
      <h1 id="publish-title" className="text-2xl font-semibold tracking-tight">Publicar en Shopify</h1>
      <Card>
        <CardHeader><CardTitle className="text-base">{info.title}</CardTitle></CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p className="text-muted-foreground">{info.imageCount} {info.imageCount === 1 ? "imagen de galería" : "imágenes de galería"} en el borrador
            {info.shop && <> · {info.shop}</>}
          </p>
          <FormAlert>{issue}</FormAlert>
          {info.shop && !info.permissions && <ShopifyForm suggestedShop={info.shop} reconnect />}
          <div className="flex flex-wrap gap-2">
            {!info.shop && (
              <Button asChild variant="outline" size="sm"><Link href="/onboarding/shopify">Conectar Shopify</Link></Button>
            )}
            {admin && <Button asChild variant="outline" size="sm"><a href={admin} target="_blank" rel="noreferrer">Abrir en Shopify</a></Button>}
            {info.url && <Button asChild variant="ghost" size="sm"><a href={info.url} target="_blank" rel="noreferrer">Ver ficha actual</a></Button>}
          </div>
        </CardContent>
      </Card>
      {!issue && info.shop && info.variantCount != null && info.variantCount > 0 && (
        <ProductPublicationForm id={id} shop={info.shop} revision={info.revision} currency={info.currency}
          suggestedPrice={info.suggestedPrice} variantCount={info.variantCount} appliedBundle={info.appliedBundle} supplier={info.supplier} />
      )}
    </section>
  );
}
