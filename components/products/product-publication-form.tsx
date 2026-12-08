"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FormAlert } from "@/components/ui/form-alert";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";

type Props = {
  id: string; shop: string; revision: string; currency: string; suggestedPrice: number | null;
  variantCount: number; appliedBundle: boolean; supplier: boolean;
};

type Result = { title: string; url: string; galleryCount: number };

export function ProductPublicationForm({ id, shop, revision, currency, suggestedPrice, variantCount, appliedBundle, supplier }: Props) {
  const [checkout, setCheckout] = useState(appliedBundle ? "easysell_bundle" : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const response = await fetch(`/api/shopify/products/${id}/publish`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          shop, revision, checkout, price: fields.get("price") ?? "",
          availability: fields.get("availability"), bundleConfirmed: fields.get("bundleConfirmed") === "on",
        }),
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
      <CardHeader><CardTitle className="text-base">Datos de venta</CardTitle></CardHeader>
      <CardContent>
        <form onSubmit={publish} className="space-y-4">
          <fieldset disabled={busy} className="grid gap-4">
            {variantCount === 1 ? (
              <div className="grid gap-1.5">
                <Label htmlFor="publish-price">Precio final en {currency}</Label>
                <Input id="publish-price" name="price" inputMode="decimal" maxLength={32} required
                  defaultValue={suggestedPrice ?? ""} aria-describedby="publish-price-description" />
                <p id="publish-price-description" className="text-sm text-muted-foreground">
                  Para un kit, ingresa el precio total de la oferta configurada en EasySell.
                </p>
              </div>
            ) : <p className="text-sm text-muted-foreground">Se conservarán los precios de las {variantCount} variantes de Shopify.</p>}
            <div className="grid gap-1.5">
              <Label htmlFor="publish-availability">Disponibilidad</Label>
              <Select id="publish-availability" name="availability" defaultValue={supplier ? "supplier" : "preserve"}
                aria-describedby="publish-stock-description">
                <option value="preserve">Usar la configuración actual de Shopify</option>
                <option value="supplier">Disponibilidad gestionada por el proveedor</option>
              </Select>
              <p id="publish-stock-description" className="text-sm text-muted-foreground">
                La segunda opción desactiva el seguimiento en Shopify y permite vender cuando la cantidad llega a cero.
              </p>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="publish-checkout">Qué se vende</Label>
              <Select id="publish-checkout" value={checkout} required onChange={(event) => setCheckout(event.target.value)}>
                <option value="" disabled>Selecciona el tipo de oferta</option>
                <option value="standard">Producto o packs por cantidad</option>
                {variantCount === 1 && <option value="easysell_bundle">Kit de productos distintos con EasySell</option>}
              </Select>
            </div>
            {checkout === "easysell_bundle" && (
              <label className="flex items-start gap-2 rounded-md border p-3 text-sm">
                <input type="checkbox" name="bundleConfirmed" className="mt-0.5 size-4 shrink-0 accent-primary" required />
                <span>Confirmo que EasySell muestra solo la oferta del kit al precio indicado y que el pedido se prepara con todos sus componentes.</span>
              </label>
            )}
            <div>
              <Button type="submit">{busy ? "Publicando en Shopify…" : "Publicar ficha en Shopify"}</Button>
            </div>
          </fieldset>
          <FormAlert>{error}</FormAlert>
          {result && (
            <div role="status" className="space-y-2 rounded-md border bg-muted/50 p-3 text-sm">
              <p><strong>{result.title}</strong> se publicó con {result.galleryCount} imágenes de galería.</p>
              <a href={result.url} target="_blank" rel="noreferrer" className="font-medium underline underline-offset-4">Ver ficha en la tienda</a>
            </div>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
