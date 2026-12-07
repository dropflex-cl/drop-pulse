"use server";

import { sessionUserId } from "@/lib/integrations/session";
import { evaluatePricing, readPricingFields, type PricingPlan } from "@/lib/products/pricing";
import { createClient } from "@/lib/supabase/server";

export type PricingActionState = {
  updatedAt: string;
  plan: PricingPlan | null;
  error: string | null;
};

export async function saveProductPricing(
  productId: string, currency: string, state: PricingActionState, formData: FormData,
): Promise<PricingActionState> {
  const updatedAt = state.updatedAt;
  const failure = (error: string) => ({ updatedAt, plan: null, error });
  if (!(await sessionUserId())) return failure("Vuelve a iniciar sesión para guardar el plan.");

  const { plan, errors } = evaluatePricing(readPricingFields((field) => formData.get(field)), currency);
  if (!plan) return failure(Object.values(errors)[0] ?? "Revisa los datos del plan.");
  const db = await createClient();
  const { data, error } = await db.rpc("save_product_pricing", {
    p_product_id: productId, p_expected_updated_at: updatedAt, p_currency: currency, p_pricing: plan.settings,
  });
  if (error?.code === "PT409") return failure("El producto cambió. Recarga la página y revisa los números antes de guardar.");
  if (error?.code === "PT404") return failure("El producto ya no está disponible.");
  if (error) return failure("No se pudo guardar el plan. Vuelve a intentarlo.");
  return { updatedAt: data.updated_at, plan, error: null };
}
