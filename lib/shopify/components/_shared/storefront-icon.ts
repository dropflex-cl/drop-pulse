import { z } from "zod";
import type { IconKey } from "../define";

export const STOREFRONT_ICON_LABELS = {
  paw: "Huella",
  heart: "Corazón",
  star: "Estrella",
  sparkles: "Destellos",
  leaf: "Hoja",
  bolt: "Rayo",
  gift: "Regalo",
} as const satisfies Partial<Record<IconKey, string>>;

export const STOREFRONT_ICON_KEYS = Object.keys(STOREFRONT_ICON_LABELS) as (keyof typeof STOREFRONT_ICON_LABELS)[];
export const storefrontIconSchema = z.enum(STOREFRONT_ICON_KEYS).nullable();
export type StorefrontIcon = z.infer<typeof storefrontIconSchema>;
