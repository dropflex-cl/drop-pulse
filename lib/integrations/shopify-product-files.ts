import "server-only";

import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { StorageApiError, type SupabaseClient } from "@supabase/supabase-js";

export class ProductPublicationError extends Error {}

export type AdminQuery = <T>(query: string, variables: Record<string, unknown>, mutation?: boolean) => Promise<T>;

type FileNode = { id: string; fileStatus: "UPLOADED" | "PROCESSING" | "READY" | "FAILED" };
type StageTarget = { url: string; resourceUrl: string; parameters: { name: string; value: string }[] };
type Errors = { userErrors: { message: string }[] };
type Asset = { id: string; type: string; source: string; storage_key?: string; url?: string; alt?: string };
type ImageSource = { filename: string; content?: Blob; url?: string; alt?: string };
const imageExtensions: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };

export function checkShopifyMutation(response: Errors, operation: string) {
  if (response.userErrors.length) throw new ProductPublicationError(operation + ". " + response.userErrors[0].message);
}

function assetUrl(url: string | undefined) {
  if (!url || !URL.canParse(url)) return null;
  const parsed = new URL(url);
  return parsed.protocol === "https:" && !parsed.username && !parsed.password && !parsed.port ? parsed : null;
}

async function imageSource(storage: SupabaseClient["storage"], owner: string, product: string, asset: Asset, signal: AbortSignal): Promise<ImageSource> {
  signal.throwIfAborted();
  const hash = createHash("sha256").update(owner).update(product).update(asset.id).update(asset.alt ?? "");
  if (asset.type === "image" && asset.source === "storage") {
    const [bucket, ...parts] = (asset.storage_key ?? "").split("/");
    if (["product-gallery", "product-references"].includes(bucket) && parts.length >= 3 &&
      parts[0] === owner && parts[1] === product && parts.every((part) => /^[\w.-]+$/.test(part) && ![".", ".."].includes(part))) {
      const { data, error } = await storage.from(bucket).download(parts.join("/"), {}, { signal });
      if (error instanceof StorageApiError && (error.code === "NoSuchKey" || error.statusCode === "404")) {
        throw new ProductPublicationError(`Falta la imagen ${asset.id} en la galería de DropFlex. Vuelve a cargarla y guarda la ficha.`);
      }
      if (error || !data) throw new ProductPublicationError(`No se pudo leer la imagen ${asset.id} de DropFlex. Intenta publicar de nuevo.`);
      const extension = imageExtensions[data.type] ?? (/\.(png|jpe?g|webp|gif)$/i.exec(parts.at(-1) ?? "")?.[1]?.toLowerCase());
      if (extension && data.size > 0 && data.size <= 20_000_000) {
        hash.update(Buffer.from(await data.arrayBuffer()));
        const mime = Object.entries(imageExtensions).find(([, ext]) => ext === extension.replace("jpeg", "jpg"))?.[0] ?? data.type;
        return { filename: `dropflex-${hash.digest("hex")}.${extension}`, content: data.slice(0, data.size, mime), alt: asset.alt };
      }
    }
  }
  const url = asset.source === "url" && assetUrl(asset.url);
  if (url && asset.type === "image") {
    const extension = /\.(png|jpe?g|webp|gif)$/i.exec(url.pathname)?.[1]?.toLowerCase() ?? "jpg";
    return { filename: `dropflex-${hash.update(url.href).digest("hex")}.${extension}`, url: url.href, alt: asset.alt };
  }
  throw new ProductPublicationError(`El archivo ${asset.id} debe ser una imagen de DropFlex, una imagen HTTPS o un archivo existente de Shopify.`);
}

async function existingFiles(query: AdminQuery, images: ImageSource[]) {
  const found = new Map<string, FileNode>();
  if (!images.length) return found;
  // Each alias keeps its own duplicate check even when Shopify omits a file.
  const variables: Record<string, string> = {};
  const fields = images.map(({ filename }, index) => {
    variables[`search${index}`] = `filename:"${filename}"`;
    return `file${index}: files(first: 2, query: $search${index}) { nodes { id fileStatus } }`;
  });
  const parameters = Object.keys(variables).map((name) => `$${name}: String!`);
  const results = await query<Record<string, { nodes: FileNode[] }>>(
    `query ExistingDropFlexFiles(${parameters.join(", ")}) { ${fields.join("\n")} }`, variables,
  );
  for (const [index, { filename }] of images.entries()) {
    const { nodes } = results[`file${index}`];
    if (nodes.length > 1) throw new ProductPublicationError("Shopify devolvió archivos duplicados para la galería.");
    if (nodes.length) found.set(filename, nodes[0]);
  }
  return found;
}

async function stageImages(query: AdminQuery, images: ImageSource[], signal: AbortSignal) {
  const local = images.filter((image): image is ImageSource & { content: Blob } => Boolean(image.content));
  const origins = new Map(images.filter(({ url }) => url).map(({ filename, url }) => [filename, url!]));
  if (!local.length) return origins;
  const { stagedUploadsCreate: result } = await query<{ stagedUploadsCreate: Errors & { stagedTargets: StageTarget[] } }>(
    `mutation StageDropFlexImages($input: [StagedUploadInput!]!) {
      stagedUploadsCreate(input: $input) { stagedTargets { url resourceUrl parameters { name value } } userErrors { message } }
    }`,
    { input: local.map(({ filename, content }) => ({ resource: "IMAGE", filename, mimeType: content.type, httpMethod: "POST" })) },
    true,
  );
  checkShopifyMutation(result, "Shopify no preparó las imágenes");
  if (result.stagedTargets.length !== local.length) throw new ProductPublicationError("Shopify devolvió destinos de carga incompletos.");
  const uploads = await Promise.allSettled(local.map(async ({ filename, content }, index) => {
    const target = result.stagedTargets[index];
    const url = assetUrl(target.url);
    if (!url || !target.resourceUrl ||
      !(url.hostname === "storage.googleapis.com" || url.hostname.endsWith(".storage.googleapis.com") ||
        url.hostname === "shopify-staged-uploads.s3.amazonaws.com")) {
      throw new ProductPublicationError("Shopify devolvió un destino de carga que DropFlex no reconoce.");
    }
    const form = new FormData();
    for (const { name, value } of target.parameters) form.append(name, value);
    form.append("file", content, filename);
    const uploaded = await fetch(url, { method: "POST", body: form, signal, redirect: "error" });
    if (!uploaded.ok) throw new ProductPublicationError("Shopify rechazó una imagen de la galería.");
    origins.set(filename, target.resourceUrl);
  }));
  for (const upload of uploads) if (upload.status === "rejected") throw upload.reason;
  return origins;
}

async function uploadBatch(query: AdminQuery, images: ImageSource[], signal: AbortSignal) {
  let found = await existingFiles(query, images);
  const missing = images.filter(({ filename }) => !found.has(filename));
  if (!missing.length) return found;
  const origins = await stageImages(query, missing, signal);
  try {
    const { fileCreate: result } = await query<{ fileCreate: Errors & { files: FileNode[] } }>(
      `mutation CreateDropFlexImages($files: [FileCreateInput!]!) {
        fileCreate(files: $files) { files { id fileStatus } userErrors { message } }
      }`,
      { files: missing.map(({ filename, alt }) => ({
        contentType: "IMAGE", filename, alt, originalSource: origins.get(filename), duplicateResolutionMode: "RAISE_ERROR",
      })) }, true,
    );
    checkShopifyMutation(result, "Shopify no procesó las imágenes");
  } catch (error) {
    found = await existingFiles(query, images);
    if (found.size !== images.length) throw error;
    return found;
  }
  // Resolve by filename because omitting failed input entries can shift result indexes.
  for (let attempt = 0; attempt < 4; attempt++) {
    found = await existingFiles(query, images);
    if (found.size === images.length) return found;
    if (attempt < 3) await delay(700, undefined, { signal });
  }
  throw new ProductPublicationError("Shopify aún está registrando los archivos. Vuelve a publicar para reutilizar las cargas.");
}

export async function uploadProductImages(
  query: AdminQuery, storage: SupabaseClient["storage"], owner: string, product: string, pending: Asset[], signal: AbortSignal,
) {
  if (pending.length > 128) throw new ProductPublicationError("Reduce la ficha a un máximo de 128 archivos.");
  const fileGids: Record<string, string> = Object.create(null);
  for (let start = 0; start < pending.length; start += 8) {
    const assets = pending.slice(start, start + 8);
    const images = await Promise.all(assets.map((asset) => imageSource(storage, owner, product, asset, signal)));
    const uploaded = await uploadBatch(query, images, signal);
    images.forEach(({ filename }, index) => { fileGids[assets[index].id] = uploaded.get(filename)!.id; });
  }
  return fileGids;
}

export async function verifyProductFiles(query: AdminQuery, ids: string[], signal: AbortSignal) {
  for (let attempt = 0; ; attempt++) {
    const { nodes } = await query<{ nodes: (FileNode | null)[] }>(
      "query VerifyDropFlexFiles($ids: [ID!]!) { nodes(ids: $ids) { id ... on File { fileStatus } } }", { ids },
    );
    if (nodes.length !== ids.length || nodes.some((node, index) => node?.id !== ids[index] || !node.fileStatus || node.fileStatus === "FAILED")) {
      throw new ProductPublicationError("Algún archivo no existe en esta tienda o Shopify rechazó su formato.");
    }
    if (nodes.every((node) => node?.fileStatus === "READY")) return;
    if (attempt === 9) throw new ProductPublicationError("Shopify sigue procesando las imágenes. Vuelve a publicar en unos segundos.");
    await delay(1_200, undefined, { signal });
  }
}
