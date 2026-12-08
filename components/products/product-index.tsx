"use client";

import { Package, RefreshCw } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { startTransition, useActionState, useEffect, useRef } from "react";
import { refreshProductIndex } from "@/app/protected/actions";
import { DropiProductLink } from "@/components/products/dropi-product-link";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";

export function ProductIndex({ shopName }: { shopName: string }) {
  const [state, refresh, pending] = useActionState(refreshProductIndex, null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    startTransition(() => refresh());
  }, [refresh]);

  const products = state?.products;

  return (
    <section aria-labelledby="products-title" className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 id="products-title" className="text-2xl font-semibold tracking-tight">Productos</h1>
          <p className="mt-0.5 break-words text-sm text-muted-foreground">
            {shopName}{products && ` · ${products.length} ${products.length === 1 ? "producto" : "productos"}`}
          </p>
        </div>
        <form action={refresh} className="shrink-0">
          <SubmitButton disabled={pending || state === null} size="sm" variant="outline" pendingLabel="Actualizando…">
            <RefreshCw aria-hidden="true" /> Actualizar
          </SubmitButton>
        </form>
      </div>

      <FormAlert>{state?.error}</FormAlert>
      {state === null && <p role="status" className="text-sm text-muted-foreground">Cargando productos…</p>}
      {products && (
        <Card className="overflow-hidden rounded-lg shadow-none">
          {products.length ? (
            <ul aria-labelledby="products-title" className="divide-y" role="list">
              {products.map((product) => (
                <li key={product.id} className="flex flex-wrap items-center gap-2.5 px-3 py-2 sm:px-4">
                  <span className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted">
                    {product.imageUrl ? (
                      <Image unoptimized src={product.imageUrl} alt="" width={36} height={36} className="size-full object-cover" />
                    ) : <Package aria-hidden="true" className="size-4 text-muted-foreground" />}
                  </span>
                  <div className="min-w-0 flex-1 basis-28 break-words text-sm font-medium">
                    {product.localId ? (
                      <Link href={`/protected/products/${product.localId}/pricing`} className="rounded-sm underline-offset-4 hover:underline">
                        {product.title}
                      </Link>
                    ) : product.title}
                  </div>
                  {product.localId && (
                    <div className="ml-auto flex flex-wrap items-center justify-end">
                      <DropiProductLink url={product.dropiUrl} title={product.title} />
                      <Button asChild variant="ghost" size="sm">
                        <Link href={`/protected/products/${product.localId}/pricing`} aria-label={`Precio y packs de ${product.title}`}>
                          Precio y packs
                        </Link>
                      </Button>
                      <Button asChild variant="ghost" size="sm">
                        <Link href={`/protected/products/${product.localId}/reviews`} aria-label={`Reseñas de ${product.title}`}>
                          Reseñas
                        </Link>
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          ) : <p className="px-3 py-4 text-sm text-muted-foreground sm:px-4">Esta tienda todavía no tiene productos.</p>}
        </Card>
      )}
    </section>
  );
}
