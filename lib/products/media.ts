import "server-only";

import { randomUUID } from "node:crypto";
import { StorageApiError } from "@supabase/supabase-js";
import sharp from "sharp";
import type { integrationAdmin } from "@/lib/integrations/store";

const galleryBucket = "product-gallery";
const stagingBucket = "product-gallery-staging";
const webpMime = "image/webp";
const galleryMaxSide = 2400;
export const galleryImageMaxBytes = 8 * 1024 * 1024;
export const galleryImageTypes = ["image/png", "image/jpeg", "image/webp"] as const;
const galleryMediaId = /^gallery-[a-f0-9-]{36}$/;

type Db = ReturnType<typeof integrationAdmin>;
type Bucket = ReturnType<Db["storage"]["from"]>;
type Dimensions = { width: number; height: number };
type GalleryMedia = Partial<Dimensions> & { type: string; source: string; storage_key?: string; mime_type?: string };

export interface ProductGalleryDocument {
  id: string;
  pdp?: { media?: Record<string, GalleryMedia> };
}

export class GalleryImageError extends Error {}

export interface ProductImageUpload {
  product_id: string;
  mime_type: typeof galleryImageTypes[number];
  size_bytes: number;
}

export async function prepareProductImageUpload(db: Db, userId: string, input: ProductImageUpload) {
  const { product_id, mime_type } = input;
  const { data: product, error: lookupError } = await db.from("products")
    .select("id").eq("id", product_id).eq("user_id", userId).maybeSingle();
  if (lookupError) throw new Error("Could not check product ownership for image upload");
  if (!product) return null;

  const mediaId = `gallery-${randomUUID()}`;
  const path = `${userId.toLowerCase()}/${product.id}/${mediaId}`;
  const { data, error } = await db.storage.from(stagingBucket).createSignedUploadUrl(path, { upsert: false });
  if (error || !data) throw new Error("Could not sign product image upload");
  return {
    media_id: mediaId,
    upload_url: data.signedUrl,
    method: "PUT",
    headers: { "Content-Type": mime_type },
    media: { type: "image", source: "storage", storage_key: `${galleryBucket}/${path}.webp`, mime_type: webpMime },
  };
}

function isMissing(error: unknown) {
  return error instanceof StorageApiError &&
    (error.code === "NoSuchKey" || error.statusCode === "404");
}

async function storedImageDimensions(gallery: Bucket, path: string): Promise<Partial<Dimensions> | null> {
  const { data, error } = await gallery.info(path);
  if (error) {
    if (isMissing(error)) return null;
    throw error;
  }
  const width = data.metadata?.width;
  const height = data.metadata?.height;
  return Number.isInteger(width) && width > 0 && Number.isInteger(height) && height > 0 ? { width, height } : {};
}

async function compressGalleryImage(blob: Blob) {
  if (!blob.size || blob.size > galleryImageMaxBytes) throw new GalleryImageError("La imagen debe pesar hasta 8 MiB.");

  try {
    const image = sharp(await blob.arrayBuffer(), { animated: true, limitInputPixels: 32_000_000 });
    const { format, pages = 1 } = await image.metadata();
    if (format !== "png" && format !== "jpeg" && format !== "webp") {
      throw new GalleryImageError("La imagen debe ser PNG, JPEG o WebP.");
    }
    if (pages === 1) image.autoOrient();
    return await image.resize({ width: galleryMaxSide, height: galleryMaxSide, fit: "inside", withoutEnlargement: true })
      .webp({ quality: pages > 1 ? 72 : 86, smartSubsample: true })
      .toBuffer({ resolveWithObject: true });
  } catch (error) {
    if (error instanceof GalleryImageError) throw error;
    throw new GalleryImageError("La imagen no se pudo convertir a WebP. Revisa el archivo y vuelve a cargarlo.");
  }
}

async function convertStagedImage(gallery: Bucket, staging: Bucket, path: string, media: GalleryMedia) {
  const finalPath = `${path}.webp`;
  const { data: original, error: downloadError } = await staging.download(path);
  if (downloadError) {
    if (!isMissing(downloadError)) throw downloadError;
    // Another save may have completed the upload and deleted the staged original.
    Object.assign(media, await storedImageDimensions(gallery, finalPath));
    return;
  }

  const { data, info } = await compressGalleryImage(original);
  if (data.byteLength > galleryImageMaxBytes) throw new GalleryImageError("El WebP supera los 8 MiB. Reduce el tamaño o la duración de la imagen y vuelve a cargarla.");
  const dimensions = { width: info.width, height: info.pageHeight ?? info.height };
  const { error } = await gallery.upload(finalPath, data, { contentType: webpMime, upsert: false, metadata: dimensions });
  if (error) {
    if (!(error instanceof StorageApiError && (error.code === "ResourceAlreadyExists" || error.statusCode === "409"))) throw error;
    Object.assign(media, await storedImageDimensions(gallery, finalPath));
  } else {
    Object.assign(media, dimensions);
  }

  return path;
}

export async function optimizeProductGallery(db: Db, userId: string, product: ProductGalleryDocument) {
  const gallery = db.storage.from(galleryBucket);
  const staging = db.storage.from(stagingBucket);
  const prefix = `${userId.toLowerCase()}/${product.id.toLowerCase()}/`;
  const images = Object.entries(product.pdp?.media ?? {}).flatMap(([id, media]) => {
    if (media.type !== "image" || media.source !== "storage" || media.mime_type !== webpMime || !galleryMediaId.test(id)) return [];
    const path = `${prefix}${id}`;
    return media.storage_key === `${galleryBucket}/${path}.webp` ? [{ path, media }] : [];
  });

  // Storage lookups are lightweight. Limit simultaneous decodes of large or animated originals separately.
  const lookupBatch = 8;
  const conversionBatch = 2;
  for (let start = 0; start < images.length; start += lookupBatch) {
    const batch = images.slice(start, start + lookupBatch);
    const dimensions = await Promise.all(batch.map(({ path }) => storedImageDimensions(gallery, `${path}.webp`)));
    const pending: typeof batch = [];
    for (const [index, image] of batch.entries()) {
      const existing = dimensions[index];
      if (existing) Object.assign(image.media, existing);
      else pending.push(image);
    }

    for (let i = 0; i < pending.length; i += conversionBatch) {
      const results = await Promise.allSettled(pending.slice(i, i + conversionBatch)
        .map(({ path, media }) => convertStagedImage(gallery, staging, path, media)));
      // Finish cleanup for successful uploads even if another image in this batch failed.
      const paths = results.flatMap((result) => result.status === "fulfilled" && result.value ? [result.value] : []);
      if (paths.length) {
        const { error } = await staging.remove(paths);
        if (error) console.error("Product MCP gallery staging cleanup error", error);
      }
      for (const result of results) if (result.status === "rejected") throw result.reason;
    }
  }
}
