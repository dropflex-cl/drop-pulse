"use client";

import { Check, ChevronDown } from "lucide-react";
import { useActionState, useId, useState } from "react";
import { saveProductPricing } from "@/app/protected/products/[id]/pricing/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FormAlert } from "@/components/ui/form-alert";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SubmitButton } from "@/components/ui/submit-button";
import {
  currencyDigits, evaluatePricing, isPricingAmount, parsePricingField, pricingDefaults,
  pricingFields, readPricingFields, type PricingField, type PricingPlan,
} from "@/lib/products/pricing";
import { cn } from "@/lib/utils";
import { PricingBreakdown } from "./pricing-breakdown";

const assumptions = [
  { name: "avg_shipping_cost", label: "Envío por pedido despachado" },
  { name: "purchase_cost_limit", label: "Costo objetivo de anuncios por pedido" },
  { name: "confirmation_rate", label: "Pedidos confirmados (%)" },
  { name: "delivery_rate", label: "Confirmados entregados (%)" },
] satisfies { name: PricingField; label: string }[];

export function ProductPricingForm({ productId, currency, updatedAt, savedPlan }: {
  productId: string; currency: string; updatedAt: string; savedPlan: PricingPlan | null;
}) {
  const id = useId();
  const digits = currencyDigits(currency);
  const money = new Intl.NumberFormat("es-CL", { style: "currency", currency, maximumFractionDigits: digits });
  const amount = new Intl.NumberFormat("es-CL", { maximumFractionDigits: digits });
  const number = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 2 });
  const percent = new Intl.NumberFormat("es-CL", { style: "percent", maximumFractionDigits: 1 });
  const symbol = money.formatToParts(0).find(({ type }) => type === "currency")?.value;
  const initial = savedPlan?.settings ?? pricingDefaults(currency);

  const [state, save] = useActionState(saveProductPricing.bind(null, productId, currency), { updatedAt, plan: null, error: null });
  const [fields, setFields] = useState<Partial<Record<PricingField, string>>>(() =>
    Object.fromEntries(pricingFields.filter((field) => field !== "unit_cost").map((field) => {
      const value = initial[field];
      return [field, value == null ? "" : (isPricingAmount(field) ? amount : number).format(value)];
    })),
  );
  const [assumptionsOpen, setAssumptionsOpen] = useState(() => assumptions.some(({ name }) => initial[name] == null));
  const [selectedUnits, setSelectedUnits] = useState(1);
  const [touched, setTouched] = useState<Partial<Record<PricingField, boolean>>>({});

  const draft = readPricingFields((field) => fields[field]);
  const { plan, errors } = evaluatePricing(draft, currency);
  // A tachado affects the advertised discount only. Keep displaying the merchant's numbers while editing it.
  const preview = plan ?? (errors.compare_at_price ? evaluatePricing({ ...draft, compare_at_price: undefined }, currency).plan : null);
  const saved = state.plan ?? savedPlan;
  const shownPlan = preview ?? saved;
  const selectedPack = shownPlan?.packs.find(({ units }) => units === selectedUnits);
  const dirty = plan != null && (!saved || pricingFields.some((field) => (plan.settings[field] ?? null) !== (saved.settings[field] ?? null)));

  const discount = draft.extra_unit_discount;
  const sliderDiscount = discount != null && Number.isFinite(discount) ? Math.min(Math.max(discount, 0), 95) : 0;
  const showAmount = (value: number | undefined) => value != null && Number.isFinite(value) ? money.format(value) : "—";
  const showRate = (value: number | undefined) => value != null && Number.isFinite(value) ? number.format(value) + "%" : "—";

  function setField(name: PricingField, value: string) {
    setFields((current) => ({ ...current, [name]: value }));
  }

  function renderField({ name, label, hint, placeholder, control }: {
    name: PricingField; label: string; hint?: string; placeholder?: string; control?: React.ReactNode;
  }) {
    const inputId = `${id}-${name}`;
    const required = name !== "sale_price" && name !== "compare_at_price";
    const monetary = isPricingAmount(name);
    const error = fields[name]?.trim() || touched[name] ? errors[name] : undefined;

    return (
      <div className="space-y-1.5" key={name}>
        <Label htmlFor={inputId}>{label}</Label>
        <div className="relative">
          {monetary && symbol && (
            <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted-foreground">
              {symbol}
            </span>
          )}
          <Input
            id={inputId} name={name} inputMode={monetary && digits === 0 ? "numeric" : "decimal"} required={required}
            value={fields[name] ?? ""} placeholder={placeholder} aria-invalid={error ? true : undefined}
            aria-describedby={error || hint ? `${inputId}-hint` : undefined}
            onChange={(event) => setField(name, event.currentTarget.value)}
            onBlur={(event) => {
              setTouched((current) => ({ ...current, [name]: true }));
              const parsed = parsePricingField(name, event.currentTarget.value);
              if (parsed !== undefined && Number.isFinite(parsed) &&
                parsed === Number(parsed.toFixed(monetary ? digits : 2)) && !errors[name]) {
                setField(name, (monetary ? amount : number).format(parsed));
              }
            }}
            className={cn("h-11 tabular-nums", monetary && symbol && (symbol.length > 1 ? "pl-12" : "pl-7"),
              error && "border-destructive")}
          />
        </div>
        {error || hint ? <p id={`${inputId}-hint`} className={cn("text-xs", error ? "text-destructive dark:text-destructive-foreground" : "text-muted-foreground")}>{error ?? hint}</p> : null}
        {control}
      </div>
    );
  }

  return (
    <Card className="rounded-lg p-4 shadow-none sm:p-6">
      <form action={save} className="space-y-5">
        {shownPlan && selectedPack && (
          <section className="space-y-4" aria-labelledby={`${id}-results`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id={`${id}-results`} className="text-lg font-semibold">{preview ? "Rentabilidad en vivo" : "Último plan guardado"}</h2>
              <div role="group" aria-label="Pack del desglose" className="flex flex-wrap gap-1">
                {shownPlan.packs.map(({ units }) => (
                  <Button
                    key={units} size="sm" type="button" variant={units === selectedUnits ? "secondary" : "ghost"}
                    aria-pressed={units === selectedUnits} onClick={() => setSelectedUnits(units)} className="min-h-11"
                  >
                    {units} {units === 1 ? "unidad" : "unidades"}
                  </Button>
                ))}
              </div>
            </div>
            <PricingBreakdown plan={shownPlan} pack={selectedPack} money={money.format} percent={percent.format} />
            <dl className="grid grid-cols-2 gap-3 border-t pt-3 text-sm tabular-nums">
              <div>
                <dt className="text-muted-foreground">CPA máximo · 1 unidad</dt>
                <dd className="font-medium">{money.format(shownPlan.max_cpa)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">ROAS de equilibrio · 1 unidad</dt>
                <dd className="font-medium">{shownPlan.beroas == null ? "Sin equilibrio" : number.format(shownPlan.beroas) + "×"}</dd>
              </div>
            </dl>
          </section>
        )}

        <div className={cn("space-y-4", shownPlan && "border-t pt-5")}>
          {renderField({ name: "unit_cost", label: "¿Cuánto pagas al proveedor por unidad?" })}
          <div className="grid gap-4 sm:grid-cols-2">
            {renderField({
              name: "sale_price", label: "Precio de venta",
              placeholder: preview ? amount.format(preview.suggested_price) : undefined,
              hint: preview
                ? `Sugerido ${money.format(preview.suggested_price)} · equilibrio ${money.format(preview.minimum_price)}`
                : "Déjalo vacío para usar el precio sugerido.",
              control: fields.sale_price && (
                <Button type="button" variant="link" size="sm" className="min-h-11 px-0" onClick={() => setField("sale_price", "")}>
                  Usar precio sugerido
                </Button>
              ),
            })}
            {renderField({
              name: "compare_at_price", label: "Precio tachado",
              hint: plan?.discount_percent != null ? number.format(plan.discount_percent) + "% de descuento" : "Opcional.",
              control: preview && preview.suggested_compare_at_price > preview.sale_price &&
                preview.compare_at_price !== preview.suggested_compare_at_price && (
                  <Button
                    type="button" variant="link" size="sm" className="min-h-11 px-0"
                    onClick={() => setField("compare_at_price", amount.format(preview.suggested_compare_at_price))}
                  >
                    Usar tachado sugerido · {money.format(preview.suggested_compare_at_price)}
                  </Button>
                ),
            })}
          </div>
        </div>

        <div className="border-t pt-3">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <p className="text-sm text-muted-foreground">
              Confirmación {showRate(draft.confirmation_rate)} · Entrega {showRate(draft.delivery_rate)}
              {" · "}Envío {showAmount(draft.avg_shipping_cost)} · Anuncios {showAmount(draft.purchase_cost_limit)}
            </p>
            <Button
              type="button" variant="outline" size="sm" className="min-h-11"
              aria-expanded={assumptionsOpen} aria-controls={`${id}-assumptions`} onClick={() => setAssumptionsOpen((open) => !open)}
            >
              {assumptionsOpen ? "Ocultar supuestos" : "Cambiar supuestos"}
              <ChevronDown aria-hidden="true" className={cn(assumptionsOpen && "rotate-180")} />
            </Button>
          </div>
          <fieldset id={`${id}-assumptions`} hidden={!assumptionsOpen} className="mt-3">
            <legend className="sr-only">Supuestos por pedido</legend>
            <div className="grid gap-4 sm:grid-cols-2">{assumptions.map(renderField)}</div>
          </fieldset>
          {!assumptionsOpen && assumptions.some(({ name }) => errors[name]) && (
            <p className="mt-2 text-xs text-destructive dark:text-destructive-foreground">Revisa los supuestos por pedido.</p>
          )}
        </div>

        <section className="space-y-3 border-t pt-5" aria-labelledby={`${id}-packs`}>
          <h2 id={`${id}-packs`} className="text-lg font-semibold">Packs</h2>
          <div className="grid items-center gap-2 sm:grid-cols-2 sm:gap-4">
            {renderField({ name: "extra_unit_discount", label: "Descuento por unidad adicional (%)" })}
            <input
              type="range" min={0} max={95} step={0.01} value={sliderDiscount}
              aria-label="Ajustar descuento por unidad adicional" aria-valuetext={showRate(sliderDiscount)}
              className="h-11 w-full cursor-pointer accent-primary"
              onChange={(event) => setField("extra_unit_discount", number.format(event.currentTarget.valueAsNumber))}
            />
          </div>
          {shownPlan && (
            <ul className="divide-y rounded-md border" aria-label="Comparación de packs">
              {shownPlan.packs.map((pack) => (
                <li key={pack.units} className="flex flex-wrap justify-between gap-x-3 gap-y-1 px-3 py-2.5 text-sm tabular-nums">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-medium">{pack.units} {pack.units === 1 ? "unidad" : "unidades"}</p>
                      {pack.recommended && pack.profit > 0 && <Badge variant="secondary">Recomendado</Badge>}
                    </div>
                    <p className="text-muted-foreground">
                      {money.format(pack.per_unit_price)} por unidad · Ahorro {money.format(pack.savings)} ({percent.format(pack.savings_rate)})
                    </p>
                    <p className={cn("font-medium", pack.profit < 0 && "text-destructive dark:text-destructive-foreground")}>
                      Ganancia {money.format(pack.profit)} · Margen {percent.format(pack.margin)}
                    </p>
                    {!pack.earns_more_than_previous && <p className="text-xs text-muted-foreground">Deja igual o menos ganancia que el pack anterior.</p>}
                  </div>
                  <p className="break-words font-semibold">{money.format(pack.price)}</p>
                </li>
              ))}
            </ul>
          )}
        </section>

        <FormAlert>{state.error ?? errors.pricing}</FormAlert>
        <div className="flex flex-wrap items-center justify-end gap-3 border-t pt-4">
          {!state.error && plan && (
            <p role="status" className="flex items-center gap-1 text-sm text-muted-foreground">
              {!dirty && <Check aria-hidden="true" className="size-4" />}
              {dirty ? (saved ? "Cambios sin guardar" : "Sin guardar") : "Plan guardado."}
            </p>
          )}
          <SubmitButton disabled={!dirty} className="min-h-11" pendingLabel="Guardando…">
            {saved ? "Guardar cambios" : "Guardar plan"}
          </SubmitButton>
        </div>
      </form>
    </Card>
  );
}
