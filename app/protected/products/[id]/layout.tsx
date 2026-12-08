import { Suspense, type ReactNode } from "react";
import { ProductSidebar } from "@/components/products/product-sidebar";
import { FormAlert } from "@/components/ui/form-alert";
import { readWorkspaceProduct } from "@/lib/products/workspace";

type LayoutProps = { children: ReactNode; params: Promise<{ id: string }> };

export default function ProductLayout(props: LayoutProps) {
  return (
    <Suspense fallback={<p role="status" className="text-sm text-muted-foreground">Cargando producto…</p>}>
      <ProductWorkspace {...props} />
    </Suspense>
  );
}

async function ProductWorkspace({ children, params }: LayoutProps) {
  const { id } = await params;
  const { product } = await readWorkspaceProduct(id);
  if (!product) return <FormAlert>No se pudo cargar el producto. Recarga la página.</FormAlert>;

  return (
    <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:gap-8">
      <ProductSidebar id={id} title={product.title} dropiUrl={product.dropi_product_url} />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
