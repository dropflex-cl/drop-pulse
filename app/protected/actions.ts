"use server";

import { sessionUserId } from "@/lib/integrations/session";
import { refreshShopifyProducts, type ProductIndexItem } from "@/lib/integrations/shopify-products";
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
    return { products: null, error: "No se pudo actualizar la lista de Shopify. Vuelve a intentarlo." };
  }
}
