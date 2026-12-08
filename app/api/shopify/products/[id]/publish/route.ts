import { z } from "zod";
import { appOrigin } from "@/lib/integrations/env";
import { ConnectionError } from "@/lib/integrations/errors";
import { sessionUserId } from "@/lib/integrations/session";
import { isShopifyDomain } from "@/lib/integrations/shopify";
import { ProductPublicationError } from "@/lib/integrations/shopify-product-files";
import { publishProduct } from "@/lib/integrations/shopify-product-publication";
import { TemplateSyncError } from "@/lib/integrations/shopify-template";
import { createClient } from "@/lib/supabase/server";

export const maxDuration = 120;

const requestSchema = z.strictObject({
  revision: z.iso.datetime({ offset: true }),
  shop: z.string().refine(isShopifyDomain),
  price: z.string().max(32),
  checkout: z.enum(["standard", "easysell_bundle"]),
  availability: z.enum(["preserve", "supplier"]),
  bundleConfirmed: z.boolean(),
});

const json = (data: unknown, status = 200) => Response.json(data, {
  status, headers: { "Cache-Control": "private, no-store" },
});

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    if (request.headers.get("origin") !== appOrigin()) return json({ error: "Solicitud no válida." }, 403);
    const owner = await sessionUserId();
    if (!owner) return json({ error: "Vuelve a iniciar sesión en DropFlex." }, 401);
    const { id } = await params;
    if (!z.uuid().safeParse(id).success) return json({ error: "Producto no válido." }, 400);
    const body = requestSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return json({ error: "Revisa los datos de publicación." }, 400);
    const db = await createClient();
    return json(await publishProduct(db, owner, id, body.data));
  } catch (error) {
    if (error instanceof ProductPublicationError || error instanceof TemplateSyncError ||
      (error instanceof ConnectionError && error.code !== "unavailable")) {
      return json({ error: error.message }, 409);
    }
    console.error("Publicar ficha en Shopify", error instanceof Error ? error.name : "Error desconocido");
    return json({ error: "No pudimos confirmar la publicación en Shopify. Puedes reintentar con los mismos datos." }, 503);
  }
}
