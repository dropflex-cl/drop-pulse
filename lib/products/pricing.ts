import { z } from "zod";

const MAX_AMOUNT = 999_999_999_999.99;
const money = z.number().min(0).max(MAX_AMOUNT);
const rate = z.number().min(0.01).max(100).multipleOf(0.01);

export const pricingSettingsSchema = z.strictObject({
  unit_cost: money.positive().describe("Precio que el usuario paga al proveedor por una unidad. Pregúntaselo para cada cálculo o guardado."),
  avg_shipping_cost: money.describe("Costo promedio por pedido despachado en la moneda del producto."),
  purchase_cost_limit: money.describe("Costo objetivo de anuncios por pedido recibido."),
  confirmation_rate: rate.describe("Porcentaje de pedidos recibidos que se confirman."),
  delivery_rate: rate.describe("Porcentaje de pedidos confirmados que se entregan."),
  extra_unit_discount: z.number().min(0).max(95).multipleOf(0.01).describe("Descuento porcentual sobre cada unidad adicional."),
  sale_price: money.positive().optional().describe("Precio manual de una unidad. Omítelo para usar el sugerido."),
  compare_at_price: money.positive().nullable().optional().describe("Precio tachado. Omítelo o usa null si no se ha definido."),
});

export type PricingSettings = z.infer<typeof pricingSettingsSchema>;
export type PricingField = keyof PricingSettings;
export type PricingErrors = Partial<Record<PricingField | "pricing", string>>;
export const pricingFields = pricingSettingsSchema.keyof().options;

export const pricingDefaults = (currency: string): Partial<PricingSettings> => ({
  ...(currency === "CLP" ? { avg_shipping_cost: 9000, purchase_cost_limit: 5000 } : {}),
  confirmation_rate: 75,
  delivery_rate: 75,
  extra_unit_discount: 50,
});

export function currencyDigits(currency: string) {
  return Math.min(2, new Intl.NumberFormat("es-CL", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2);
}

const LARGE_UNIT_CURRENCIES = new Set(["CLP", "COP", "PYG", "ARS", "CRC"]);
const MONEY_FIELDS = ["unit_cost", "avg_shipping_cost", "purchase_cost_limit", "sale_price", "compare_at_price"] as const;

export function isPricingAmount(field: PricingField) {
  return MONEY_FIELDS.some((amount) => amount === field);
}

export function parsePricingField(field: PricingField, input: string) {
  const value = input.trim();
  if (!value) return undefined;
  if (isPricingAmount(field) && /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(value)) {
    return Number(value.replaceAll(".", "").replace(",", "."));
  }
  return /^\d+([.,]\d+)?$/.test(value) ? Number(value.replace(",", ".")) : NaN;
}

export function readPricingFields(read: (field: PricingField) => FormDataEntryValue | undefined | null) {
  const values: Partial<Record<PricingField, number>> = {};
  for (const field of pricingFields) {
    const value = read(field);
    if (typeof value !== "string") continue;
    const parsed = parsePricingField(field, value);
    if (parsed !== undefined) values[field] = parsed;
  }
  return values;
}

const FIELD_ERRORS: Record<PricingField, string> = {
  unit_cost: "Indica cuánto pagas al proveedor por una unidad.",
  avg_shipping_cost: "Ingresa el costo de envío por pedido. Puedes usar 0.",
  purchase_cost_limit: "Ingresa el costo objetivo de anuncios por pedido. Puedes usar 0.",
  confirmation_rate: "Ingresa un porcentaje entre 0,01 y 100.",
  delivery_rate: "Ingresa un porcentaje entre 0,01 y 100.",
  extra_unit_discount: "Ingresa un descuento entre 0 y 95.",
  sale_price: "Ingresa un precio de venta mayor que cero.",
  compare_at_price: "Ingresa un precio tachado mayor que el precio de venta.",
};

export function evaluatePricing(input: unknown, currency: string) {
  const errors: PricingErrors = {};
  const parsed = pricingSettingsSchema.safeParse(input);
  if (!parsed.success) {
    for (const { path } of parsed.error.issues) {
      const field = path[0] as PricingField;
      if (Object.hasOwn(FIELD_ERRORS, field)) errors[field] = FIELD_ERRORS[field];
      else errors.pricing = "Revisa los datos del plan de precios.";
    }
    return { plan: null, errors };
  }

  const settings = parsed.data;
  const digits = currencyDigits(currency);
  for (const field of MONEY_FIELDS) {
    const value = settings[field];
    if (value != null && value !== Number(value.toFixed(digits))) {
      errors[field] = digits === 0 ? "Ingresa un importe entero." : "Revisa los decimales del importe.";
    }
  }
  if (Object.keys(errors).length) return { plan: null, errors };

  const plan = computePricingPlan(settings, currency, digits);
  if (plan.compare_at_price != null && plan.compare_at_price <= plan.sale_price) {
    return { plan: null, errors: { compare_at_price: FIELD_ERRORS.compare_at_price } };
  }
  if (plan.packs.some(({ price, minimum_price }) => price > MAX_AMOUNT || minimum_price > MAX_AMOUNT)) {
    return { plan: null, errors: { pricing: "Los costos o precios calculados superan el importe permitido." } };
  }
  return { plan, errors };
}

function shippingCostPerDelivery(settings: PricingSettings) {
  return settings.avg_shipping_cost / (settings.delivery_rate / 100);
}

function computePricingPlan(settings: PricingSettings, currency: string, digits: number) {
  const largeUnits = LARGE_UNIT_CURRENCIES.has(currency);
  const step = largeUnits ? 100 : 1;
  const charmStep = largeUnits ? 1000 : 10;
  const charmEnding = largeUnits ? 990 : 9;
  const charmPrice = (amount: number) => Math.ceil((amount - charmEnding) / charmStep) * charmStep + charmEnding;
  const moneyAmount = (amount: number) => Number(amount.toFixed(digits));
  const confirmation = settings.confirmation_rate / 100;
  const delivery = settings.delivery_rate / 100;
  const delivered = confirmation * delivery;
  const shipping = shippingCostPerDelivery(settings);
  const acquisition = settings.purchase_cost_limit / delivered;

  // Shipping is paid on dispatch and ads on order creation. Only product cost scales by units.
  const rawMinimum = (units: number) => settings.unit_cost * units + shipping + acquisition;
  const minimumPrice = (units: number) => Math.ceil(rawMinimum(units) / step) * step;
  const suggestedPrice = charmPrice(rawMinimum(1));
  const salePrice = settings.sale_price ?? suggestedPrice;
  const compareAtPrice = settings.compare_at_price ?? null;
  const maxCpa = (salePrice - settings.unit_cost) * delivered - settings.avg_shipping_cost * confirmation;
  const packs = [1, 2, 3].map((units) => {
    const referencePrice = moneyAmount(salePrice * units);
    const rawPrice = salePrice * (1 + (units - 1) * (1 - settings.extra_unit_discount / 100));
    // A pack should never cost more than the same units purchased separately.
    const price = units === 1 ? salePrice : Math.min(referencePrice, charmPrice(rawPrice));
    const floor = minimumPrice(units);
    const profit = moneyAmount(price - floor);
    const savings = moneyAmount(referencePrice - price);
    return {
      units, price, minimum_price: floor, profit, margin: profit / price,
      per_unit_price: price / units, reference_price: referencePrice, savings,
      savings_rate: savings / referencePrice,
    };
  });
  const single = packs[0];
  let recommended = single.units;
  for (let index = 1; index < packs.length; index++) {
    if (packs[index].profit <= 0 || packs[index].profit <= packs[index - 1].profit) break;
    recommended = packs[index].units;
  }
  return {
    settings, currency, sale_price: salePrice, compare_at_price: compareAtPrice,
    minimum_price: single.minimum_price,
    suggested_price: suggestedPrice,
    suggested_compare_at_price: charmPrice(salePrice * 1.3),
    discount_percent: compareAtPrice == null ? null : Math.round((1 - salePrice / compareAtPrice) * 100),
    profit: single.profit, margin: single.margin, max_cpa: maxCpa,
    beroas: maxCpa > 0 ? salePrice / maxCpa : null,
    packs: packs.map((pack, index) => ({
      ...pack,
      earns_more_than_previous: index === 0 || pack.profit > packs[index - 1].profit,
      profit_multiple: single.profit > 0 ? pack.profit / single.profit : null,
      recommended: pack.units === recommended,
    })),
  };
}

export type PricingPlan = ReturnType<typeof computePricingPlan>;
export type PricingPack = PricingPlan["packs"][number];

export function pricingPackCosts(plan: PricingPlan, pack: PricingPack) {
  const product = plan.settings.unit_cost * pack.units;
  const shipping = Number(shippingCostPerDelivery(plan.settings).toFixed(currencyDigits(plan.currency)));
  // Group the remaining cost and rounding under ads so the displayed amounts reconcile to the minimum.
  const acquisition = pack.minimum_price - (product + shipping);
  return { product, shipping, acquisition };
}

export function readSavedPricing(stored: unknown, currency: string): PricingPlan | null {
  if (!stored || typeof stored !== "object" || !("currency" in stored) || stored.currency !== currency || !("settings" in stored)) return null;
  return evaluatePricing(stored.settings, currency).plan;
}

export interface ProductPricingContext {
  title: string;
  currency: string;
  updated_at: string;
  pricing: unknown;
}
