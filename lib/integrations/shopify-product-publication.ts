import "server-only";

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { currencyDigits, parsePricingField } from "@/lib/products/pricing";
import { prepareProductPublication, variantChanges } from "@/lib/shopify/shrine/publication.mjs";
import { shrineReleasePath } from "@/lib/shopify/shrine/release.mjs";
import { readThemeArchive } from "@/lib/shopify/shrine/source.mjs";
import { keys, namespace } from "@/lib/shopify/shrine/values.mjs";
import { ConnectionError } from "./errors";
import { hasShopifyProductPermissions, shopifyQuery, withShopifyLease } from "./shopify";
import { shopifyTemplateStatus, shopToken } from "./shopify-template";
import {
  checkShopifyMutation, ProductPublicationError, uploadProductImages, verifyProductFiles, type AdminQuery,
} from "./shopify-product-files";
import { databaseError, integrationAdmin, integrationToken, shopifyConnection, shopifyIsConnected } from "./store";

const PRODUCT = `query DropFlexTargetProduct($id: ID!) {
  shop { currencyCode }
  product(id: $id) {
    id title updatedAt status onlineStoreUrl templateSuffix
    variants(first: 100) {
      pageInfo { hasNextPage }
      nodes { id price compareAtPrice inventoryPolicy availableForSale inventoryItem { tracked } }
    }
    pdp: metafield(namespace: "dropflex", key: "shrine_pdp") { value }
    files: metafield(namespace: "dropflex", key: "shrine_files") { value }
    gallery: metafield(namespace: "dropflex", key: "shrine_gallery") { value }
  }
}`;

type Variant = {
  id: string; price: string; compareAtPrice: string | null;
  inventoryPolicy: "DENY" | "CONTINUE"; availableForSale: boolean; inventoryItem: { tracked: boolean };
};
type Target = {
  id: string; title: string; updatedAt: string; status: string; onlineStoreUrl: string | null;
  templateSuffix: string | null;
  variants: { nodes: Variant[]; pageInfo: { hasNextPage: boolean } };
} & Record<"pdp" | "files" | "gallery", { value: string } | null>;

type Options = {
  revision: string; shop: string; price: string; checkout: "standard" | "easysell_bundle";
  availability: "preserve" | "supplier"; bundleConfirmed: boolean;
};

type Product = {
  title: string; pdp_status: string;
  pdp: {
    sections: { enabled: boolean; type: string; content: { title_override?: string; items?: unknown[] } }[];
  };
  id: string; user_id: string; updated_at: string; currency: string; shopify_gid?: string; shopify_product_id?: string;
  price?: number; pricing?: { settings?: { sale_price?: number } };
};

function linkedProductGid(product: Pick<Product, "shopify_product_id" | "shopify_gid">) {
  const fallback = product.shopify_product_id && `gid://shopify/Product/${product.shopify_product_id}`;
  const id = product.shopify_gid ?? fallback;
  if (!id || !/^gid:\/\/shopify\/Product\/[1-9]\d*$/.test(id) || (fallback && fallback !== id)) return null;
  return id;
}

async function readDocument(db: SupabaseClient, id: string, owner: string) {
  const { data, error } = await db.rpc("get_product_document", { p_product_id: id });
  if (error) databaseError("Leer ficha para Shopify", error);
  const document = data as Product | null;
  return document?.id === id && document.user_id === owner ? document : null;
}

async function productTarget(query: AdminQuery, id: string) {
  const { product, shop } = await query<{ product: Target | null; shop: { currencyCode: string } }>(PRODUCT, { id });
  if (!product || product.id !== id) throw new ProductPublicationError("El producto vinculado no existe en esta tienda.");
  return { product, currency: shop.currencyCode };
}

function equalJson(actual: string | undefined, expected: string) {
  if (!actual) return false;
  function normalizedJson(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(normalizedJson);
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(Object.entries(value).sort(([first], [second]) => first.localeCompare(second))
      .map(([key, nested]) => [key, normalizedJson(nested)]));
  }
  return JSON.stringify(normalizedJson(JSON.parse(actual))) === JSON.stringify(normalizedJson(JSON.parse(expected)));
}

function normalMoney(amount: unknown, currency: string) {
  const value = Number(amount);
  return Number.isFinite(value) ? value.toFixed(currencyDigits(currency)) : null;
}

function requestedPrice(raw: string, currency: string, count: number) {
  if (count !== 1) {
    if (raw.trim()) throw new ProductPublicationError("Configura el precio de cada variante en Shopify.");
    return null;
  }
  const parsed = parsePricingField("sale_price", raw);
  const amount = normalMoney(parsed, currency);
  if (parsed == null || !amount || parsed < 0.01 || parsed > 999_999_999_999.99 || Number(amount) !== parsed) {
    throw new ProductPublicationError(`Ingresa el precio final en ${currency} con los decimales que admite la moneda.`);
  }
  return amount;
}

async function ensureDefinitions(query: AdminQuery) {
  const definitions = [
    { key: keys.document, name: "DropFlex Shrine · ficha", type: "json" },
    { key: keys.files, name: "DropFlex Shrine · archivos", type: "list.file_reference" },
    { key: keys.gallery, name: "DropFlex Shrine · galería", type: "list.file_reference" },
  ];
  const read = () => query<{
    metafieldDefinitions: { nodes: { key: string; type: { name: string } }[] };
  }>(`query DropFlexDefinitions($namespace: String!) {
    metafieldDefinitions(first: 100, ownerType: PRODUCT, namespace: $namespace) { nodes { key type { name } } }
  }`, { namespace });
  const { metafieldDefinitions } = await read();
  for (const definition of definitions) {
    const existing = metafieldDefinitions.nodes.find(({ key }) => key === definition.key);
    if (existing) {
      if (existing.type.name !== definition.type) throw new ProductPublicationError(`El metafield ${definition.key} tiene un tipo incompatible.`);
      continue;
    }
    const { metafieldDefinitionCreate } = await query<{ metafieldDefinitionCreate: { userErrors: { message: string }[] } }>(
      `mutation DefineDropFlexProductField($definition: MetafieldDefinitionInput!) {
        metafieldDefinitionCreate(definition: $definition) { userErrors { message } }
      }`, { definition: { ...definition, namespace, ownerType: "PRODUCT", access: { storefront: "PUBLIC_READ" } } }, true,
    );
    if (metafieldDefinitionCreate.userErrors.length) {
      const current = await read();
      if (!current.metafieldDefinitions.nodes.some(({ key, type }) => key === definition.key && type.name === definition.type)) {
        checkShopifyMutation(metafieldDefinitionCreate, "No pudimos preparar los campos de DropFlex");
      }
    }
  }
}

export async function productPublicationInfo(db: SupabaseClient, owner: string, id: string) {
  const [product, connection] = await Promise.all([readDocument(db, id, owner), shopifyConnection(owner)]);
  if (!product) return null;
  const gid = linkedProductGid(product);
  const shop = shopifyIsConnected(connection) ? connection?.shop_domain ?? null : null;
  const permissions = Boolean(connection && hasShopifyProductPermissions(connection.scopes));
  const title = product.pdp.sections.find((section: { enabled: boolean; type: string }) =>
    section.enabled && section.type === "identity")?.content.title_override?.trim() || product.title;
  const gallery = product.pdp.sections.find((section: { enabled: boolean; type: string }) => section.enabled && section.type === "gallery");
  const info = {
    title, revision: product.updated_at, currency: product.currency, gid, shop, permissions, imageCount: gallery?.content.items?.length ?? 0,
    suggestedPrice: product.pricing?.settings?.sale_price ?? product.price ?? null,
    variantCount: null as number | null, url: null as string | null, appliedBundle: false, supplier: false, error: "",
  };
  if (!gid || !shop) return info;
  try {
    const authorization = await shopToken(owner);
    if (!authorization || authorization.shop.shop_domain !== shop) throw new ConnectionError("expired");
    const target = await productTarget(<T>(query: string, variables: Record<string, unknown>) =>
      shopifyQuery<T>(shop, authorization.token, query, variables), gid);
    const variants = target.product.variants.nodes;
    const variantCount = variants.length;
    const applied = target.product.pdp?.value ? JSON.parse(target.product.pdp.value) : null;
    return {
      ...info, variantCount, url: target.product.onlineStoreUrl,
      appliedBundle: applied?.main?.checkout_mode === "easysell_bundle",
      supplier: variants.length > 0 && variants.every((variant) => !variant.inventoryItem.tracked && variant.inventoryPolicy === "CONTINUE"),
      error: target.currency !== product.currency ? "La moneda de la ficha y la moneda de Shopify deben coincidir."
        : target.product.variants.pageInfo.hasNextPage ? "Este producto supera las 100 variantes que admite esta publicación."
          : target.product.status !== "ACTIVE" || !target.product.onlineStoreUrl ? "Activa este producto y agrégalo al canal Tienda online en Shopify antes de publicar la ficha."
            : "",
    };
  } catch (error) {
    return { ...info, error: error instanceof ProductPublicationError ? error.message : "No pudimos leer las variantes de Shopify." };
  }
}

export async function publishProduct(db: SupabaseClient, owner: string, id: string, options: Options) {
  const product = await readDocument(db, id, owner);
  if (!product || product.updated_at !== options.revision) throw new ProductPublicationError("La ficha cambió. Recarga la página para revisar la última versión.");
  if (product.pdp_status === "archived") throw new ProductPublicationError("La ficha está archivada.");
  const gid = linkedProductGid(product);
  if (!gid) throw new ProductPublicationError("Vincula el producto con Shopify antes de publicar.");
  if (options.checkout === "easysell_bundle" && !options.bundleConfirmed) {
    throw new ProductPublicationError("Confirma la configuración del kit y su precio en EasySell antes de publicarlo.");
  }

  const authorization = await shopToken(owner);
  if (!authorization || authorization.shop.shop_domain !== options.shop) throw new ConnectionError("expired");
  if (!hasShopifyProductPermissions(authorization.shop.scopes)) throw new ConnectionError("permissions");
  const status = await shopifyTemplateStatus(owner);
  if (status.kind !== "current" || status.role !== "MAIN" || status.shop !== options.shop) {
    throw new ProductPublicationError("Actualiza y activa el tema de DropFlex en Shopify antes de publicar la ficha.");
  }
  const theme = readThemeArchive(await readFile(join(/*turbopackIgnore: true*/ process.cwd(), shrineReleasePath)));

  return withShopifyLease(owner, options.shop, async () => {
    const signal = AbortSignal.timeout(72_000);
    const shop = await shopifyConnection(owner);
    if (!shop || !shopifyIsConnected(shop) || shop.shop_domain !== options.shop ||
      shop.shop_gid !== authorization.shop.shop_gid || shop.connected_at !== authorization.shop.connected_at) {
      throw new ConnectionError("expired");
    }
    if (!hasShopifyProductPermissions(shop.scopes)) throw new ConnectionError("permissions");
    const token = await integrationToken("shopify", owner);
    if (!token) throw new ConnectionError("expired");
    const query: AdminQuery = (document, variables, mutation) =>
      shopifyQuery(shop.shop_domain, token, document, variables, signal, { retryServerErrors: !mutation });
    const assertTheme = async () => {
      const { theme } = await query<{ theme: { role: string; processing: boolean } | null }>(
        "query DropFlexPublicationTheme($id: ID!) { theme(id: $id) { role processing } }", { id: status.themeId });
      if (theme?.role !== "MAIN" || theme.processing) throw new ProductPublicationError("El tema activo cambió en Shopify. Vuelve a revisar la publicación.");
    };

    const draft = await productTarget(query, gid);
    const target = draft.product;
    if (target.status !== "ACTIVE" || !target.onlineStoreUrl) throw new ProductPublicationError("Activa el producto en el canal Tienda online de Shopify.");
    if (draft.currency !== product.currency) throw new ProductPublicationError("La moneda de la ficha y la moneda de Shopify deben coincidir.");
    const variants = target.variants.nodes;
    if (!variants.length || target.variants.pageInfo.hasNextPage) throw new ProductPublicationError("La publicación admite entre 1 y 100 variantes existentes.");
    if (options.checkout === "easysell_bundle" && variants.length !== 1) {
      throw new ProductPublicationError("El kit de EasySell requiere una sola variante en el producto principal.");
    }
    const price = requestedPrice(options.price, product.currency, variants.length);
    if (options.availability === "preserve" && !variants.some(({ availableForSale }) => availableForSale)) {
      throw new ProductPublicationError("Shopify indica que todas las variantes están agotadas. Actualiza el inventario o elige disponibilidad gestionada por el proveedor.");
    }
    const prepare = { ownerId: owner, checkout: options.checkout, price: price === null ? product.price : Number(price) };
    const plan = prepareProductPublication(product, theme, { ...prepare, fileGids: {} });
    if (plan.issues.length) throw new ProductPublicationError(`Revisa la ficha en DropFlex. ${plan.issues.map(({ code, section }) => [code, section].filter(Boolean).join(" ")).join(", ")}.`);
    await assertTheme();
    // The draft was read with the merchant session. Only the server can read private files.
    const storage = integrationAdmin().storage;
    const fileGids = await uploadProductImages(query, storage, owner, id, plan.pending_media, signal);
    const payload = prepareProductPublication(product, theme, { ...prepare, fileGids });
    if (!payload.ready) throw new ProductPublicationError("Revisa los archivos y las secciones de la ficha antes de publicar.");
    const referenced = new Set<string>(payload.native.gallery);
    for (const field of payload.metafields.filter(({ type }) => type === "list.file_reference")) {
      for (const id of JSON.parse(field.value) as string[]) referenced.add(id);
    }
    if (referenced.size) await verifyProductFiles(query, [...referenced], signal);
    await ensureDefinitions(query);
    const [latest, current] = await Promise.all([readDocument(db, id, owner), productTarget(query, gid), assertTheme()]);
    if (latest?.updated_at !== options.revision) throw new ProductPublicationError("La ficha cambió durante la carga. Recarga la página y vuelve a publicar.");
    if (current.product.updatedAt !== target.updatedAt || current.product.onlineStoreUrl !== target.onlineStoreUrl ||
      JSON.stringify(current.product.variants) !== JSON.stringify(target.variants)) {
      throw new ProductPublicationError("El producto cambió en Shopify durante la carga. Revisa el producto y vuelve a publicar.");
    }

    const updates = variantChanges(variants, { price, availability: options.availability },
      (value: string) => normalMoney(value, product.currency));
    // Confirm sale terms first so the new landing never opens at a stale price.
    if (updates.length) {
      const { productVariantsBulkUpdate } = await query<{ productVariantsBulkUpdate: { userErrors: { message: string }[] } }>(
        `mutation ApplyDropFlexVariants($id: ID!, $variants: [ProductVariantsBulkInput!]!) {
          productVariantsBulkUpdate(productId: $id, variants: $variants, allowPartialUpdates: false) { userErrors { message } }
        }`, { id: gid, variants: updates }, true,
      );
      checkShopifyMutation(productVariantsBulkUpdate, "Shopify rechazó el precio o la disponibilidad");
    }

    const fields = payload.metafields;
    const seo = { title: payload.native.seo?.title, description: payload.native.seo?.description };
    const { productUpdate } = await query<{ productUpdate: { userErrors: { message: string }[]; product: { id: string } | null } }>(
      `mutation ApplyDropFlexProduct($input: ProductUpdateInput!) {
        productUpdate(product: $input) { product { id } userErrors { message } }
      }`,
      { input: {
        id: gid, title: payload.native.title, descriptionHtml: payload.native.description_html || undefined,
        seo: seo.title || seo.description ? seo : undefined, templateSuffix: payload.native.template_suffix, metafields: fields,
      } }, true,
    );
    checkShopifyMutation(productUpdate, "Shopify rechazó la ficha");
    if (productUpdate.product?.id !== gid) throw new ProductPublicationError("Shopify no confirmó el guardado de la ficha.");

    const obsolete = payload.remove_metafields.filter(({ key }) =>
      (key === keys.files && target.files) || (key === keys.gallery && target.gallery));
    if (obsolete.length) {
      const { metafieldsDelete } = await query<{ metafieldsDelete: { userErrors: { message: string }[] } }>(
        `mutation ClearUnusedDropFlexFields($fields: [MetafieldIdentifierInput!]!) {
          metafieldsDelete(metafields: $fields) { userErrors { message } }
        }`, { fields: obsolete.map((field) => ({ ...field, ownerId: gid })) }, true,
      );
      checkShopifyMutation(metafieldsDelete, "Shopify no retiró las referencias antiguas. Puedes reintentar");
    }

    const published = (await productTarget(query, gid)).product;
    const storedFields = new Map([
      [keys.document, published.pdp?.value],
      [keys.files, published.files?.value],
      [keys.gallery, published.gallery?.value],
    ]);
    const confirmedFields = fields.every(({ key, value }) => equalJson(storedFields.get(key), value))
      && obsolete.every(({ key }) => !storedFields.get(key));
    const visible = published.variants.nodes.some(({ availableForSale }) => availableForSale);
    const inventoryConfirmed = !variantChanges(published.variants.nodes, { price, availability: options.availability },
      (value: string) => normalMoney(value, product.currency)).length;
    if (!published.onlineStoreUrl || published.title !== payload.native.title || published.templateSuffix !== payload.native.template_suffix ||
      !confirmedFields || !inventoryConfirmed || !visible) {
      throw new ProductPublicationError("Shopify recibió la ficha, pero falta confirmar la galería o la disponibilidad. Espera unos segundos y vuelve a publicar.");
    }
    return { title: published.title, url: published.onlineStoreUrl, galleryCount: payload.native.gallery.length, variants: published.variants.nodes.length };
  });
}
