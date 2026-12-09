"use server";

import { revalidatePath } from "next/cache";
import { readWorkspaceProduct } from "@/lib/products/workspace";
import { defaultAccent, landingPalette, normalizeHex } from "@/lib/shopify/shrine/palette.mjs";

export type AccentActionState = {
  accent: string;
  secondary: string | null;
  updatedAt: string;
  error?: string;
  saved?: boolean;
};

export async function saveProductAccent(
  id: string, state: AccentActionState, formData: FormData,
): Promise<AccentActionState> {
  const failure = (error: string) => ({ ...state, error, saved: false });
  const choice = formData.get("accent");
  const selectedAccent = normalizeHex(choice);
  if (!selectedAccent && choice !== "current") return failure("Selecciona un color válido.");

  const { db, product, userId } = await readWorkspaceProduct(id);
  const saveError = "No se pudo guardar el color. Vuelve a intentarlo.";
  const conflict = "La ficha cambió. Recarga la página para revisar el color antes de guardar.";
  if (!product) return failure(saveError);
  if (product.updated_at !== state.updatedAt) return failure(conflict);

  const appearance = product.appearance;
  const tokens = appearance?.color_tokens;
  const currentAccent = normalizeHex(tokens?.brand) ?? defaultAccent;
  const accent = selectedAccent ?? currentAccent;
  const { secondary } = landingPalette(accent, choice === "current" ? tokens?.secondary : null);
  const { data, error } = await db.from("products")
    .update({ appearance: { ...appearance, color_tokens: { ...tokens, brand: accent, secondary } } })
    .eq("id", id).eq("user_id", userId).eq("updated_at", product.updated_at)
    .select("updated_at").maybeSingle();
  if (error) return failure(saveError);
  if (!data) return failure(conflict);

  revalidatePath(`/protected/products/${id}`, "layout");
  return { accent, secondary, updatedAt: data.updated_at, saved: true };
}
