import { pricingPackCosts, type PricingPack, type PricingPlan } from "@/lib/products/pricing";
import { cn } from "@/lib/utils";

export function PricingBreakdown({ plan, pack, money, percent }: {
  plan: PricingPlan;
  pack: PricingPack;
  money: (value: number) => string;
  percent: (value: number) => string;
}) {
  const costs = pricingPackCosts(plan, pack);
  const parts = [
    { label: "Producto", value: costs.product, color: "bg-chart-1" },
    { label: "Envío, con los pedidos sin entregar", value: costs.shipping, color: "bg-chart-2" },
    { label: "Anuncios, con el redondeo de equilibrio", value: costs.acquisition, color: "bg-chart-3" },
    { label: "Ganancia", value: pack.profit, color: "bg-chart-4" },
  ];
  const barTotal = Math.max(pack.minimum_price, pack.price);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3 tabular-nums">
        <div>
          <p className="text-sm text-muted-foreground">Ganancia por pedido entregado</p>
          <p className={cn("break-words text-3xl font-semibold tracking-tight", pack.profit < 0 && "text-destructive dark:text-destructive-foreground")}>
            {money(pack.profit)}
          </p>
        </div>
        <div className="text-right">
          <p className="text-sm text-muted-foreground">Margen</p>
          <p className="text-xl font-semibold">{percent(pack.margin)}</p>
        </div>
      </div>
      <div aria-hidden="true" className="flex h-2.5 overflow-hidden rounded-full bg-muted">
        {parts.filter((part) => part.value > 0).map((part) => (
          <span key={part.label} className={part.color} style={{ width: `${part.value / barTotal * 100}%` }} />
        ))}
      </div>
      <dl className="divide-y border-y text-sm tabular-nums">
        {parts.map(({ label, value, color }) => (
          <div className="flex items-start justify-between gap-3 py-2" key={label}>
            <dt className="flex items-start gap-2">
              <span aria-hidden="true" className={cn("mt-1.5 size-2 shrink-0 rounded-full", value < 0 ? "bg-destructive" : color)} />
              {label}
            </dt>
            <dd className={cn("text-right font-medium", value < 0 && "text-destructive dark:text-destructive-foreground")}>{money(value)}</dd>
          </div>
        ))}
      </dl>
      <dl className="grid grid-cols-2 gap-3 text-sm tabular-nums">
        <div>
          <dt className="text-muted-foreground">Precio de venta del pack</dt>
          <dd className="font-semibold">{money(pack.price)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Precio de equilibrio del pack</dt>
          <dd className="font-semibold">{money(pack.minimum_price)}</dd>
        </div>
      </dl>
    </div>
  );
}
