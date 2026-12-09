"use client";

import { Check } from "lucide-react";
import { useActionState, useState } from "react";
import { saveProductAccent, type AccentActionState } from "@/app/protected/products/[id]/appearance/actions";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { productAccentOptions } from "@/lib/products/accent.mjs";
import { landingPalette, readableText } from "@/lib/shopify/shrine/palette.mjs";

export function ProductAccentForm({ id, accent, secondary, updatedAt }: Pick<AccentActionState, "accent" | "secondary" | "updatedAt"> & { id: string }) {
  const [state, save, pending] = useActionState(saveProductAccent.bind(null, id), { accent, secondary, updatedAt });
  const [selected, setSelected] = useState(accent);
  const current = landingPalette(state.accent, state.secondary);
  const palette = selected === state.accent ? current : landingPalette(selected);
  const options = productAccentOptions.some((option) => option.hex === state.accent)
    ? productAccentOptions
    : [...productAccentOptions, { hex: state.accent, secondary: current.secondary, name: "Personalizado", description: "Acento guardado en esta ficha." }];

  return (
    <Card>
      <CardHeader>
        <CardTitle id="product-accent-title" className="text-base">Color de acento y secundario</CardTitle>
        <CardDescription id="product-accent-description">
          Elige una combinación para el botón de compra, las cintas y los detalles. El cambio se aplica al volver a publicar la ficha en Shopify.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form action={save} className="space-y-4">
          <fieldset aria-labelledby="product-accent-title" aria-describedby="product-accent-description"
            disabled={pending} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {options.map(({ hex, secondary, name, description }) => (
              <label key={hex} className="relative cursor-pointer">
                <input type="radio" name="accent" value={hex} checked={selected === hex}
                  onChange={() => setSelected(hex)} aria-label={name} aria-describedby={`accent-${hex.slice(1)}`}
                  className="peer sr-only" />
                <span className="flex h-full items-start gap-3 rounded-lg border p-3 peer-checked:border-foreground peer-checked:bg-muted/50 peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-card peer-disabled:cursor-wait">
                  <span aria-hidden="true" className="relative h-8 w-11 shrink-0">
                    <span className="grid size-8 place-items-center rounded-full border border-black/10"
                      style={{ backgroundColor: hex, color: readableText(hex) }}>
                      {selected === hex && <Check className="size-4" />}
                    </span>
                    <span className="absolute bottom-0 right-0 size-5 rounded-full border-2 border-card"
                      style={{ backgroundColor: hex === state.accent ? current.secondary : secondary }} />
                  </span>
                  <span className="space-y-1">
                    <span className="block text-sm font-medium leading-5">{name}</span>
                    <span id={`accent-${hex.slice(1)}`} className="block text-sm leading-5 text-muted-foreground">{description}</span>
                  </span>
                </span>
              </label>
            ))}
          </fieldset>

          <div className="space-y-3 rounded-lg border p-3"
            style={{ backgroundColor: palette.paper, borderColor: palette.border, color: palette.ink }}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium">Vista previa de la ficha</p>
              <span className="rounded-md px-4 py-2 text-sm font-semibold"
                style={{ backgroundColor: palette.button, color: palette.onButton }}>Comprar ahora</span>
            </div>
            <div className="grid overflow-hidden rounded-md min-[380px]:grid-cols-2">
              <span className="px-3 py-2 text-xs font-medium"
                style={{ backgroundColor: palette.layers.front, color: palette.layers.frontText }}>Acento {palette.brand}</span>
              <span className="px-3 py-2 text-xs font-medium"
                style={{ backgroundColor: palette.layers.back, color: palette.layers.backText }}>Secundario {palette.layers.back}</span>
            </div>
          </div>

          <FormAlert>{state.error}</FormAlert>
          <div className="flex flex-wrap items-center gap-3">
            <SubmitButton disabled={selected === state.accent && state.secondary !== null} pendingLabel="Guardando…">Guardar colores</SubmitButton>
            <p role="status" className="text-sm text-muted-foreground">
              {state.saved && selected === state.accent ? "Colores guardados en el borrador." : ""}
            </p>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
