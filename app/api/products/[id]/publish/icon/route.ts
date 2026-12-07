import { storefrontIconCommand } from "@/lib/product-intelligence/storefront-icon-service";
import { createContextRepository } from "@/lib/product-intelligence/repository";
import { storefrontIconInputs } from "@/lib/product-intelligence/storefront-icon-schemas";
import { errorResponse, json, ownedProduct, ProductApiError } from "@/lib/products/http";

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const { userId } = await ownedProduct(id);
    const body = await json<{ icon: unknown; idempotency_key?: string }>(req);
    const input = storefrontIconInputs.save_storefront_icon.safeParse({
      product_id: id, icon: body?.icon, idempotency_key: body?.idempotency_key,
    });
    if (!input.success) throw new ProductApiError("Elige un ícono de la lista.", 400, "icon");
    const result = await storefrontIconCommand(createContextRepository(), {
      userId, actorId: userId, actorKind: "merchant", scopes: ["product_intelligence:write"],
    }, { tool: "save_storefront_icon", input: input.data }, req.signal);
    if (!result.ok) throw new ProductApiError("No pudimos guardar el ícono. Intenta de nuevo.");
    return Response.json({ icon: result.data.icon });
  } catch (e) {
    return errorResponse(e, "No pudimos guardar el ícono. Intenta de nuevo.");
  }
}
