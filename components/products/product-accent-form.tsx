"use client";

import { Check } from "lucide-react";
import { useActionState, useState } from "react";
import { saveProductAccent } from "@/app/protected/products/[id]/appearance/actions";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { productAccentOptions } from "@/lib/products/accent.mjs";
import { landingPalette, readableText } from "@/lib/shopify/shrine/palette.mjs";

export function ProductAccentForm({ id, accent, updatedAt }: { id: string; accent: string; updatedAt: string }) {
  const [state, save, pending] = useActionState(saveProductAccent.bind(null, id), { accent, updatedAt });
  const [selected, setSelected] = useState(accent);
  const palette = landingPalette(selected);
  const options = productAccentOptions.some((option) => option.hex === state.accent)
    ? productAccentOptions
    : [...productAccentOptions, { hex: state.accent, name: "Personalizado", description: "Color guardado en esta ficha." }];

  return (
    <Card>
      <CardHeader>
        <CardTitle id="product-accent-title" className="text-base">Color de acento</CardTitle>
        <CardDescription id="product-accent-description">
          Elige el color de los botones y detalles de la landing. El cambio se aplica al volver a publicar la ficha en Shopify.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form action={save} className="space-y-4">
          <fieldset aria-labelledby="product-accent-title" aria-describedby="product-accent-description"
            disabled={pending} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {options.map(({ hex, name, description }) => (
              <label key={hex} className="relative cursor-pointer">
                <input type="radio" name="accent" value={hex} checked={selected === hex}
                  onChange={() => setSelected(hex)} aria-label={name} aria-describedby={`accent-${hex.slice(1)}`}
                  className="peer sr-only" />
                <span className="flex h-full items-start gap-3 rounded-lg border p-3 peer-checked:border-foreground peer-checked:bg-muted/50 peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-card peer-disabled:cursor-wait">
                  <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full border border-black/10"
                    style={{ backgroundColor: hex, color: readableText(hex) }}>
                    {selected === hex && <Check className="size-4" />}
                  </span>
                  <span className="space-y-1">
                    <span className="block text-sm font-medium leading-5">{name}</span>
                    <span id={`accent-${hex.slice(1)}`} className="block text-sm leading-5 text-muted-foreground">{description}</span>
                  </span>
                </span>
              </label>
            ))}
          </fieldset>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3"
            style={{ backgroundColor: palette.paper, borderColor: palette.border, color: palette.ink }}>
            <p className="text-sm font-medium">Vista previa del botón de compra</p>
            <span className="rounded-md px-4 py-2 text-sm font-semibold"
              style={{ backgroundColor: palette.button, color: palette.onButton }}>Comprar ahora</span>
          </div>

          <FormAlert>{state.error}</FormAlert>
          <div className="flex flex-wrap items-center gap-3">
            <SubmitButton disabled={selected === state.accent} pendingLabel="Guardando…">Guardar color</SubmitButton>
            <p role="status" className="text-sm text-muted-foreground">
              {state.saved && selected === state.accent ? "Color guardado en el borrador." : ""}
            </p>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
