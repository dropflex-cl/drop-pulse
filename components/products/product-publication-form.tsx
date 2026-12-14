"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FormAlert } from "@/components/ui/form-alert";
import type { publicationSale } from "@/lib/products/publication";

type Props = {
  id: string; shop: string; revision: string; currency: string; shopifyRevision: string;
  sale: ReturnType<typeof publicationSale>["summary"];
};

type Result = { title: string; url: string; galleryCount: number };

export function ProductPublicationForm({ id, shop, revision, currency, shopifyRevision, sale }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const money = new Intl.NumberFormat("es-CL", { style: "currency", currency });

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/shopify/products/${id}/publish`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shop, revision, shopifyRevision }),
      });
      const data = await response.json();
      if (response.ok) setResult(data);
      else setError(data.error ?? "No pudimos confirmar la publicación.");
    } catch {
      setError("No pudimos confirmar la publicación. Revisa la tienda o vuelve a intentarlo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Condiciones de venta</CardTitle></CardHeader>
      <CardContent className="space-y-4 text-sm">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span>{sale.bundle ? "Kit de EasySell" : "Precio por unidad"} · {currency}</span>
          <span className="tabular-nums">
            {sale.compare != null && <s className="mr-2 text-muted-foreground">{money.format(sale.compare)}</s>}
            <strong>{money.format(sale.price)}</strong>
          </span>
        </div>
        {sale.packs.length > 1 && (
          <ul className="divide-y border-y">
            {sale.packs.map(pack => (
              <li className="flex justify-between gap-3 py-2" key={pack.units}>
                <span>{pack.title}</span>
                <span className="shrink-0 tabular-nums">{money.format(pack.price)}</span>
              </li>
            ))}
          </ul>
        )}
        {sale.easySell && (
          <details className="text-muted-foreground">
            <summary className="cursor-pointer font-medium text-foreground">Configurar packs en EasySell</summary>
            <p className="mt-2">Crea una oferta por cantidad sin preselección. Solo se mostrarán los packs cuyo precio coincida con EasySell.</p>
            <ul className="mt-2">
              {sale.packs.map(pack => {
                const discount = sale.price * pack.units - pack.price;
                return <li key={pack.units}>{pack.title} · {discount > 0 ? `Descuento fijo de ${money.format(discount)}` : "Sin descuento"}</li>;
              })}
            </ul>
          </details>
        )}
        <p className="text-muted-foreground">
          El proveedor gestiona el stock. Shopify dejará de controlar el inventario y permitirá vender con stock cero.
        </p>
        {sale.legacyPacks && <p>Shopify conservará la variante de una unidad y eliminará las variantes de packs. Cada pack se venderá por cantidad.</p>}
        <form onSubmit={publish} className="space-y-3">
          {!result && <Button type="submit" disabled={busy}>{busy ? "Publicando en Shopify…" : "Publicar en Shopify"}</Button>}
          <FormAlert>{error}</FormAlert>
          {result && (
            <div role="status" className="space-y-2 rounded-md border bg-muted/50 p-3">
              <p><strong>{result.title}</strong> se publicó en Shopify.</p>
              <a href={result.url} target="_blank" rel="noreferrer" className="font-medium underline underline-offset-4">Ver ficha en la tienda</a>
            </div>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
