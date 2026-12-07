"use client";

import { useActionState, useState } from "react";
import { saveProductPricing } from "@/app/protected/products/[id]/pricing/actions";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { FormAlert } from "@/components/ui/form-alert";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SubmitButton } from "@/components/ui/submit-button";
import { currencyDigits, evaluatePricing, pricingDefaults, pricingFields, readPricingFields, type PricingField, type PricingPlan } from "@/lib/products/pricing";

const prices = [
  { name: "unit_cost", label: "¿Cuánto pagas al proveedor por unidad?" },
  { name: "sale_price", label: "Precio de venta", hint: "Déjalo vacío para usar el precio sugerido." },
  { name: "compare_at_price", label: "Precio tachado", hint: "Opcional." },
] satisfies { name: PricingField; label: string; hint?: string }[];

const assumptions = [
  { name: "avg_shipping_cost", label: "Envío por pedido despachado" },
  { name: "purchase_cost_limit", label: "Costo objetivo de anuncios por pedido" },
  { name: "confirmation_rate", label: "Confirmación (%)", min: 0.01, max: 100 },
  { name: "delivery_rate", label: "Entrega de confirmados (%)", min: 0.01, max: 100 },
  { name: "extra_unit_discount", label: "Descuento por unidad adicional (%)", min: 0, max: 95 },
] satisfies { name: PricingField; label: string; min?: number; max?: number }[];

export function ProductPricingForm({ productId, currency, updatedAt, savedPlan }: {
  productId: string; currency: string; updatedAt: string; savedPlan: PricingPlan | null;
}) {
  const [state, save] = useActionState(saveProductPricing.bind(null, productId, currency), { updatedAt, plan: null, error: null });
  const [fields, setFields] = useState<Partial<Record<PricingField, string>>>(() => {
    const initial = savedPlan?.settings ?? pricingDefaults(currency);
    return Object.fromEntries(pricingFields.filter((field) => field !== "unit_cost")
      .map((field) => [field, String(initial[field] ?? "")]));
  });
  const preview = evaluatePricing(readPricingFields((field) => fields[field]), currency);
  const shownPlan = preview.plan ?? state.plan ?? savedPlan;
  const moneyStep = 10 ** -currencyDigits(currency);

  function renderField({ name, label, hint, min, max }: { name: PricingField; label: string; hint?: string; min?: number; max?: number }) {
    const required = name !== "sale_price" && name !== "compare_at_price";
    const step = max === undefined ? moneyStep : 0.01;
    const minimum = min ?? (name === "avg_shipping_cost" || name === "purchase_cost_limit" ? 0 : step);
    return (
      <div className="space-y-1.5" key={name}>
        <Label htmlFor={name}>{label}</Label>
        <Input
          id={name} name={name} type="number" min={minimum} max={max} step={step} required={required}
          value={fields[name] ?? ""} aria-describedby={hint ? `${name}-hint` : undefined}
          onChange={(event) => setFields({ ...fields, [name]: event.target.value })}
          className="h-11 tabular-nums"
        />
        {hint && <p id={`${name}-hint`} className="text-xs text-muted-foreground">{hint}</p>}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <Card className="rounded-lg p-4 shadow-none sm:p-5">
        <form action={save} className="space-y-5">
          {renderField(prices[0])}
          <div className="grid gap-4 sm:grid-cols-2">{prices.slice(1).map(renderField)}</div>
          <fieldset className="space-y-3 border-t pt-4">
            <legend className="float-left mb-3 w-full text-sm font-semibold">Supuestos por pedido</legend>
            <div className="clear-both grid gap-4 sm:grid-cols-2">{assumptions.map(renderField)}</div>
          </fieldset>
          <FormAlert>{state.error ?? (fields.unit_cost ? Object.values(preview.errors)[0] : null)}</FormAlert>
          <div className="flex flex-wrap items-center gap-3">
            <SubmitButton className="min-h-11" pendingLabel="Guardando…">Guardar plan</SubmitButton>
            {state.plan && <p role="status" className="text-sm text-muted-foreground">Plan guardado.</p>}
          </div>
        </form>
      </Card>
      {shownPlan && <PricingResults plan={shownPlan} live={Boolean(preview.plan)} />}
    </div>
  );
}

function PricingResults({ plan, live }: { plan: PricingPlan; live: boolean }) {
  const money = new Intl.NumberFormat("es-CL", { style: "currency", currency: plan.currency, maximumFractionDigits: currencyDigits(plan.currency) });
  const percent = new Intl.NumberFormat("es-CL", { style: "percent", maximumFractionDigits: 1 });
  const ratio = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 2 });
  const single = [
    ["Precio mínimo", money.format(plan.minimum_price)],
    ["Precio sugerido", money.format(plan.suggested_price)],
    ["Tachado sugerido", money.format(plan.suggested_compare_at_price)],
    ["CPA máximo", money.format(plan.max_cpa)],
    ["ROAS de equilibrio", plan.beroas == null ? "Sin equilibrio" : `${ratio.format(plan.beroas)}×`],
  ];
  return (
    <section aria-labelledby="pricing-results" className="space-y-3">
      <h2 id="pricing-results" className="text-lg font-semibold">{live ? "Vista previa" : "Último plan guardado"}</h2>
      <Card className="space-y-3 rounded-lg p-4 shadow-none">
        <h3 className="text-sm font-semibold">Precio de una unidad</h3>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {single.map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="break-words text-sm font-medium tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      </Card>
      <ul className="grid gap-3 sm:grid-cols-3">
        {plan.packs.map((pack) => (
          <li key={pack.units}>
            <Card className="h-full space-y-2 rounded-lg p-4 shadow-none">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-medium">{pack.units} {pack.units === 1 ? "unidad" : "unidades"}</h3>
                {pack.recommended && pack.profit > 0 && <Badge variant="secondary">Recomendado</Badge>}
              </div>
              <p className="break-words text-xl font-semibold tabular-nums">{money.format(pack.price)}</p>
              <dl className="space-y-1 text-sm tabular-nums">
                <div className="flex flex-wrap justify-between gap-x-2"><dt className="text-muted-foreground">Por unidad</dt><dd>{money.format(pack.per_unit_price)}</dd></div>
                <div className="flex flex-wrap justify-between gap-x-2"><dt className="text-muted-foreground">Ganancia</dt><dd>{money.format(pack.profit)} · {percent.format(pack.margin)}</dd></div>
                <div className="flex flex-wrap justify-between gap-x-2"><dt className="text-muted-foreground">Ahorro del cliente</dt><dd>{money.format(pack.savings)}</dd></div>
              </dl>
            </Card>
          </li>
        ))}
      </ul>
    </section>
  );
}
