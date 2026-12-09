"use client";

import { Check, RotateCcw } from "lucide-react";
import { useActionState, useState } from "react";
import { saveProductAppearance, type AppearanceActionState } from "@/app/protected/products/[id]/appearance/actions";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { productAccentOptions } from "@/lib/products/accent.mjs";
import { decorativeIcons } from "@/lib/products/decorative-icons.mjs";
import { landingPalette, readableText } from "@/lib/shopify/shrine/palette.mjs";

function DecorativeIcon({ path, className }: { path: string; className: string }) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d={path} />
    </svg>
  );
}

export function ProductAccentForm({ id, accent, secondary, icon, updatedAt }: Pick<AppearanceActionState, "accent" | "secondary" | "icon" | "updatedAt"> & { id: string }) {
  const [state, save, pending] = useActionState(saveProductAppearance.bind(null, id), { accent, secondary, icon, updatedAt });
  const preset = productAccentOptions.find((option) => option.hex === state.accent);
  const hasCustomPair = !preset || (state.secondary !== null && state.secondary !== preset.secondary);
  const [selected, setSelected] = useState(hasCustomPair ? "current" : accent);
  const [selectedIcon, setSelectedIcon] = useState<string>(icon ?? "");
  const palette = selected === "current" ? landingPalette(state.accent, state.secondary) : landingPalette(selected);
  const hasChanges = palette.brand !== state.accent || palette.secondary !== state.secondary || selectedIcon !== (state.icon ?? "");
  const iconOptions = [{ value: "", label: "Del tema", path: "" }, ...Object.entries(decorativeIcons).map(([value, option]) => ({ value, ...option }))];
  const iconPath = iconOptions.find(({ value }) => value === selectedIcon)?.path;
  const options = productAccentOptions.map((option) => ({ ...option, value: option.hex }));
  if (hasCustomPair) {
    options.push({ value: "current", hex: state.accent, secondary: landingPalette(state.accent, state.secondary).secondary,
      name: "Combinación actual", description: "Colores que ya tiene esta ficha." });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Colores e ícono de la ficha</CardTitle>
        <CardDescription id="product-accent-description">
          Elige los colores y el ícono decorativo. Los cambios se aplican al volver a publicar la ficha en Shopify.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form action={save} className="space-y-4">
          <fieldset aria-labelledby="product-accent-title" aria-describedby="product-accent-description"
            disabled={pending} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <legend id="product-accent-title" className="mb-2 text-sm font-medium">Color de acento y secundario</legend>
            {options.map(({ value, hex, secondary, name, description }) => (
              <label key={value} className="relative cursor-pointer">
                <input type="radio" name="accent" value={value} checked={selected === value}
                  onChange={() => setSelected(value)} aria-label={name} aria-describedby={`accent-${value.replace("#", "")}`}
                  className="peer sr-only" />
                <span className="flex h-full items-start gap-3 rounded-lg border p-3 peer-checked:border-foreground peer-checked:bg-muted/50 peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-card peer-disabled:cursor-wait">
                  <span aria-hidden="true" className="relative h-8 w-11 shrink-0">
                    <span className="grid size-8 place-items-center rounded-full border border-black/10"
                      style={{ backgroundColor: hex, color: readableText(hex) }}>
                      {selected === value && <Check className="size-4" />}
                    </span>
                    <span className="absolute bottom-0 right-0 size-5 rounded-full border-2 border-card"
                      style={{ backgroundColor: secondary }} />
                  </span>
                  <span className="space-y-1">
                    <span className="block text-sm font-medium leading-5">{name}</span>
                    <span id={`accent-${value.replace("#", "")}`} className="block text-sm leading-5 text-muted-foreground">{description}</span>
                  </span>
                </span>
              </label>
            ))}
          </fieldset>

          <fieldset disabled={pending} aria-describedby="product-icon-help" className="space-y-2">
            <legend className="text-sm font-medium">Ícono decorativo</legend>
            <p id="product-icon-help" className="text-sm text-muted-foreground">Se usa en las olas, las cintas, Comunidad y los avatares sin foto del FAQ.</p>
            <div className="grid grid-cols-2 gap-2 min-[380px]:grid-cols-3 sm:grid-cols-4">
              {iconOptions.map(({ value, label, path }) => (
                <label key={value} className="relative cursor-pointer">
                  <input type="radio" name="decorative_icon" value={value} checked={selectedIcon === value}
                    onChange={() => setSelectedIcon(value)} className="peer sr-only" />
                  <span className="flex h-full min-h-11 items-center gap-2 rounded-md border px-2 py-2 text-sm peer-checked:border-foreground peer-checked:bg-muted/50 peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-card peer-disabled:cursor-wait">
                    {path ? <DecorativeIcon path={path} className="size-4 shrink-0" /> : <RotateCcw aria-hidden="true" className="size-4 shrink-0" />}
                    <span className="min-w-0 break-words">{label}</span>
                    {selectedIcon === value && <Check aria-hidden="true" className="ml-auto size-3.5 shrink-0" />}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="space-y-3 rounded-lg border p-3"
            style={{ backgroundColor: palette.paper, borderColor: palette.border, color: palette.ink }}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium">Vista previa de la ficha</p>
              <span className="rounded-md px-4 py-2 text-sm font-semibold"
                style={{ backgroundColor: palette.button, color: palette.onButton }}>Comprar ahora</span>
            </div>
            <div className="grid overflow-hidden rounded-md min-[380px]:grid-cols-2">
              {(["back", "front"] as const).map((band) => (
                <span key={band} className="flex items-center gap-2 px-3 py-2 text-xs font-medium"
                  style={{ backgroundColor: palette.ribbons[band], color: band === "back" ? palette.ribbons.backText : palette.ribbons.frontText }}>
                  <DecorativeIcon path={iconPath || decorativeIcons.star.path} className="size-3.5 shrink-0" />
                  {band === "back" ? "Cinta posterior" : "Cinta delantera"}
                </span>
              ))}
            </div>
            <div className="grid gap-2 min-[380px]:grid-cols-2">
              {Object.entries(palette.waves).map(([role, { base, layer, detail, label, labelText }]) => (
                <div key={role} className="flex items-center gap-2 rounded-md border-t-4 px-3 py-2 text-xs font-medium"
                  style={{ backgroundColor: base, borderColor: layer, color: detail }}>
                  <DecorativeIcon path={iconPath || decorativeIcons.paw.path} className="size-3.5 shrink-0" />
                  <span className="inline-block rounded-full px-2 py-1" style={{ backgroundColor: label, color: labelText }}>
                    {role === "primary" ? "Olas primarias" : "Olas secundarias"}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <FormAlert>{state.error}</FormAlert>
          <div className="flex flex-wrap items-center gap-3">
            <SubmitButton disabled={!hasChanges} pendingLabel="Guardando…">Guardar apariencia</SubmitButton>
            <p role="status" className="text-sm text-muted-foreground">
              {state.saved && !hasChanges ? "Apariencia guardada en el borrador." : ""}
            </p>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
