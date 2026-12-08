import "server-only";

import { dropiProductUrl } from "@/lib/products/dropi";
import { ConnectionError } from "./errors";
import { refreshShopifyConnection, shopifyQuery, withShopifyLease } from "./shopify";
import { databaseError, integrationAdmin, integrationToken, isExpired, shopifyConnection, shopifyIsConnected } from "./store";

const PRODUCTS_QUERY = /* GraphQL */ `
  query DropFlexProducts($first: Int!, $after: String, $query: String!) {
    shop { id }
    products(first: $first, after: $after, sortKey: ID, query: $query) {
      nodes {
        id title handle status
        dropiProduct: metafield(namespace: "dropi", key: "_dropi_product") { value }
        featuredMedia { preview { image { url(transform: { maxWidth: 80, maxHeight: 80 }) } } }
      }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

const CHECK_PRODUCTS_QUERY = /* GraphQL */ `
  query DropFlexCheckProducts($ids: [ID!]!) {
    shop { id }
    nodes(ids: $ids) { id }
  }
`;

const PRODUCT_GID = /^gid:\/\/shopify\/Product\/(\d+)$/;
const PRODUCT_STATUS = { ACTIVE: "active", DRAFT: "draft", ARCHIVED: "archived", UNLISTED: "unlisted" } as const;
const ALL_STATUSES = "status:active,draft,archived,unlisted";
const PAGE_SIZE = 100;
const LOCAL_PAGE_SIZE = 500;
const PAGES_PER_ID_RANGE = 100;
const LOCAL_PRODUCT_FIELDS = "id,shopify_product_id,shopify_gid,title,dropi_product_url";

type ShopConnection = NonNullable<Awaited<ReturnType<typeof shopifyConnection>>>;
type Admin = ReturnType<typeof integrationAdmin>;
type ShopifyProductNode = {
  id: string;
  title: string;
  handle: string;
  status: keyof typeof PRODUCT_STATUS;
  dropiProduct: { value: string } | null;
  featuredMedia: { preview: { image: { url: string } | null } | null } | null;
};
type CatalogPage = {
  shop: { id: string };
  products: { nodes: ShopifyProductNode[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } };
};
type LocalProduct = {
  id: string;
  shopify_product_id: string | null;
  shopify_gid: string | null;
  title: string;
  dropi_product_url: string | null;
};

export type ProductIndexItem = {
  id: string;
  localId: string | null;
  title: string;
  imageUrl: string | null;
  dropiUrl: string | null;
};

function shopifyProductId(row: LocalProduct) {
  return row.shopify_product_id ?? PRODUCT_GID.exec(row.shopify_gid ?? "")?.[1];
}

function localProductsByShopifyId(rows: LocalProduct[]) {
  const products = new Map<string, LocalProduct>();
  for (const row of rows) {
    const shopifyId = shopifyProductId(row);
    if (shopifyId && (row.shopify_product_id || !products.has(shopifyId))) products.set(shopifyId, row);
  }
  return products;
}

async function loadCatalog(shop: ShopConnection, token: string) {
  const products = new Map<string, ShopifyProductNode>();
  const cursors = new Set<string>();
  let after: string | null = null;
  let rangeStart: string | null = null;
  let lastId: string | null = null;

  for (;;) {
    const query = rangeStart ? `${ALL_STATUSES} id:>${rangeStart}` : ALL_STATUSES;
    const page: CatalogPage = await shopifyQuery<CatalogPage>(shop.shop_domain, token, PRODUCTS_QUERY, { first: PAGE_SIZE, after, query });
    if (page.shop?.id !== shop.shop_gid || !Array.isArray(page.products?.nodes)) throw new ConnectionError("unavailable");
    for (const node of page.products.nodes) {
      const numericId = PRODUCT_GID.exec(node?.id)?.[1];
      if (!numericId || typeof node.title !== "string" || !Object.hasOwn(PRODUCT_STATUS, node.status)) {
        throw new ConnectionError("unavailable");
      }
      products.set(numericId, node);
      lastId = numericId;
    }
    const { hasNextPage, endCursor } = page.products.pageInfo;
    if (hasNextPage === false) return products;
    if (hasNextPage !== true || !endCursor || cursors.has(endCursor) || !lastId) throw new ConnectionError("unavailable");
    cursors.add(endCursor);
    after = endCursor;
    if (cursors.size === PAGES_PER_ID_RANGE) {
      // Keep each cursor chain below Shopify's deep-pagination limit.
      if (rangeStart === lastId) throw new ConnectionError("unavailable");
      rangeStart = lastId;
      cursors.clear();
      after = null;
    }
  }
}

async function loadLocalProducts(db: Admin, userId: string) {
  const rows: LocalProduct[] = [];
  let after: string | undefined;

  for (;;) {
    const query = db.from("products").select(LOCAL_PRODUCT_FIELDS).eq("user_id", userId)
      .or("shopify_product_id.not.is.null,shopify_gid.not.is.null").order("id").limit(LOCAL_PAGE_SIZE);
    const { data, error } = after ? await query.gt("id", after) : await query;
    if (error) databaseError("Leer productos de DropFlex", error);
    rows.push(...data);
    if (data.length < LOCAL_PAGE_SIZE) return rows;
    after = data.at(-1)?.id;
  }
}

export async function savedShopifyProducts(userId: string): Promise<ProductIndexItem[]> {
  const saved = localProductsByShopifyId(await loadLocalProducts(integrationAdmin(), userId));
  return [...saved].map(([id, product]) => ({
    id: `gid://shopify/Product/${id}`, localId: product.id, title: product.title,
    imageUrl: null, dropiUrl: product.dropi_product_url,
  }));
}

async function cleanProduct(db: Admin, userId: string, lease: string, productId: string, shopifyId: string) {
  let lastBatch: string | undefined;
  for (;;) {
    const { data, error } = await db.rpc("cleanup_missing_shopify_product", {
      p_user_id: userId, p_lease: lease, p_product_id: productId, p_shopify_id: shopifyId,
    });
    if (error) databaseError("Limpiar producto de Shopify", error);
    const files = data as { bucket_id: string; object_name: string }[];
    // An empty result means the RPC has already removed the product and its dependent rows.
    if (!files.length) return;
    const batch = JSON.stringify(files);
    if (batch === lastBatch) throw new Error("Storage no eliminó los archivos del producto");
    lastBatch = batch;

    const byBucket = new Map<string, string[]>();
    for (const { bucket_id, object_name } of files) {
      const paths = byBucket.get(bucket_id) ?? [];
      paths.push(object_name);
      byBucket.set(bucket_id, paths);
    }
    for (const [bucket, paths] of byBucket) {
      const { error: failure } = await db.storage.from(bucket).remove(paths);
      if (failure) throw new Error(`Eliminar archivos de producto (${failure.name})`);
    }
  }
}

async function reconcileCatalog(userId: string, shop: ShopConnection, token: string, catalog: Map<string, ShopifyProductNode>) {
  return withShopifyLease(userId, shop.shop_domain, async (lease) => {
    const current = await shopifyConnection(userId);
    if (!current || !shopifyIsConnected(current) || current.connected_at !== shop.connected_at || current.shop_gid !== shop.shop_gid) {
      throw new ConnectionError("expired");
    }

    const db = integrationAdmin();
    const local = await loadLocalProducts(db, userId);
    let installed = localProductsByShopifyId(local);
    const missing = local.flatMap((row) => {
      const shopifyId = shopifyProductId(row);
      return shopifyId && !catalog.has(shopifyId) ? [{ id: row.id, shopifyId }] : [];
    });

    const additions = [...catalog.entries()].filter(([id]) => !installed.has(id));
    let reload = false;
    for (let i = 0; i < additions.length; i += LOCAL_PAGE_SIZE) {
      const rows = additions.slice(i, i + LOCAL_PAGE_SIZE).map(([id, product]) => ({
        user_id: userId, shopify_product_id: id, shopify_gid: product.id, title: product.title,
        handle: product.handle || null, currency: shop.currency, shopify_status: PRODUCT_STATUS[product.status],
        dropi_product_url: dropiProductUrl(product.dropiProduct?.value),
      }));
      const { data, error } = await db.from("products")
        .upsert(rows, { onConflict: "user_id,shopify_product_id", ignoreDuplicates: true })
        .select(LOCAL_PRODUCT_FIELDS);
      if (error) databaseError("Guardar catálogo de Shopify", error);
      for (const row of data) installed.set(row.shopify_product_id, row);
      if (data.length !== rows.length) reload = true;
    }
    if (reload) installed = localProductsByShopifyId(await loadLocalProducts(db, userId));

    const links = [...catalog].flatMap(([shopifyId, node]) => {
      const product = installed.get(shopifyId);
      const url = dropiProductUrl(node.dropiProduct?.value);
      return product && url && product.dropi_product_url !== url ? [{ product, shopifyId, url }] : [];
    });
    for (let i = 0; i < links.length; i += LOCAL_PAGE_SIZE) {
      const batch = links.slice(i, i + LOCAL_PAGE_SIZE);
      const { error } = await db.rpc("sync_shopify_dropi_product_urls", {
        p_user_id: userId, p_lease: lease,
        p_links: batch.map(({ product, shopifyId, url }) => ({ id: product.id, shopify_id: shopifyId, url })),
      });
      if (error) databaseError("Guardar enlaces de Dropi", error);
      for (const { product, url } of batch) product.dropi_product_url = url;
    }

    let cleanupFailure: unknown;
    for (let i = 0; i < missing.length; i += PAGE_SIZE) {
      const batch = missing.slice(i, i + PAGE_SIZE);
      const ids = batch.map(({ shopifyId }) => `gid://shopify/Product/${shopifyId}`);
      // Verify candidates individually in case the catalog changed while its pages were being read.
      const check = await shopifyQuery<{ shop: { id: string }; nodes: ({ id: string } | null)[] }>(
        shop.shop_domain, token, CHECK_PRODUCTS_QUERY, { ids },
      );
      if (check.shop?.id !== shop.shop_gid || !Array.isArray(check.nodes) || check.nodes.length !== batch.length ||
          check.nodes.some((node, index) => node !== null && node?.id !== ids[index])) {
        throw new ConnectionError("unavailable");
      }
      for (const [index, { id, shopifyId }] of batch.entries()) {
        if (check.nodes[index] !== null) continue;
        try {
          await cleanProduct(db, userId, lease, id, shopifyId);
        } catch (failure) {
          cleanupFailure ??= failure;
        }
      }
    }
    if (cleanupFailure) throw cleanupFailure;
    return installed;
  });
}

export async function refreshShopifyProducts(userId: string, shop: ShopConnection) {
  if (isExpired(shop.token_expires_at, 30_000)) await refreshShopifyConnection(userId, shop.shop_domain);
  const token = await integrationToken("shopify", userId);
  if (!token) throw new ConnectionError("expired");

  const catalog = await loadCatalog(shop, token);
  let local: Map<string, LocalProduct>;
  let error = null;

  try {
    local = await reconcileCatalog(userId, shop, token, catalog);
  } catch (failure) {
    console.error("Sincronizar catálogo de Shopify", failure instanceof Error ? failure.message : "Error desconocido");
    error = "No se pudo completar la sincronización de DropFlex. Vuelve a actualizar.";
    local = localProductsByShopifyId(await loadLocalProducts(integrationAdmin(), userId));
  }
  const products: ProductIndexItem[] = [...catalog].map(([id, node]) => ({
    id: node.id, localId: local.get(id)?.id ?? null, title: node.title,
    imageUrl: node.featuredMedia?.preview?.image?.url ?? null,
    dropiUrl: local.get(id)?.dropi_product_url ?? null,
  }));
  return { products, error };
}
