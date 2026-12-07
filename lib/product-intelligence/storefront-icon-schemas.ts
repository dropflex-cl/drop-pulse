import { z } from "zod";
import { storefrontIconSchema } from "@/lib/shopify/components/_shared/storefront-icon";

export const storefrontIconTools = ["get_storefront_icon", "save_storefront_icon"] as const;
const product = z.strictObject({ product_id: z.string().uuid() });

export const storefrontIconInputs = {
  get_storefront_icon: product,
  save_storefront_icon: product.extend({
    icon: storefrontIconSchema.describe("Ícono de Comunidad y las cintas del producto. null restaura los íconos del tema."),
    idempotency_key: z.string().regex(/^[A-Za-z0-9._:-]{8,128}$/).default(() => crypto.randomUUID()),
    dry_run: z.boolean().default(false),
  }),
};

export function storefrontIconOutputs(error: z.ZodType) {
  const failure = z.strictObject({ ok: z.literal(false), request_id: z.string().uuid(), error });
  const success = z.strictObject({
    ok: z.literal(true), product_id: z.string().uuid(), request_id: z.string().uuid(),
    revision: z.number().int().nonnegative(),
    data: z.strictObject({ icon: storefrontIconSchema, dry_run: z.boolean() }),
  });
  return {
    get_storefront_icon: z.union([failure, success.extend({
      data: success.shape.data.extend({ options: z.array(z.strictObject({ key: storefrontIconSchema.unwrap(), label: z.string() })) }),
    })]),
    save_storefront_icon: z.union([failure, success]),
  };
}
