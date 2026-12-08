"use server";

import { sessionUserId } from "@/lib/integrations/session";
import { refreshShopifyProducts, savedShopifyProducts, type ProductIndexItem } from "@/lib/integrations/shopify-products";
import { shopifyConnection, shopifyIsConnected } from "@/lib/integrations/store";

type ProductIndexState = { products: ProductIndexItem[] | null; error: string | null };

export async function refreshProductIndex(): Promise<ProductIndexState> {
  const userId = await sessionUserId();
  if (!userId) return { products: null, error: "Vuelve a iniciar sesión para ver tus productos." };

  try {
    const shop = await shopifyConnection(userId);
    if (!shop || !shopifyIsConnected(shop)) {
      return { products: null, error: "Vuelve a conectar Shopify desde la configuración de DropFlex." };
    }
    return await refreshShopifyProducts(userId, shop);
  } catch (failure) {
    console.error("Cargar catálogo de Shopify", failure instanceof Error ? failure.name : "Error desconocido");
    const saved = await savedShopifyProducts(userId).catch((error: unknown) => {
      console.error("Leer catálogo guardado", error instanceof Error ? error.message : "Error desconocido");
      return [];
    });
    if (saved.length) return { products: saved, error: "No se pudo actualizar Shopify. Estás viendo los productos guardados en DropFlex." };
    return { products: null, error: "No se pudo actualizar la lista de Shopify. Vuelve a intentarlo." };
  }
}
