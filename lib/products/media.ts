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

export async function optimizeProductGallery(db: Db, userId: string, product: ProductGalleryDocument) {
  const gallery = db.storage.from(galleryBucket);
  const staging = db.storage.from(stagingBucket);
  const prefix = `${userId.toLowerCase()}/${product.id.toLowerCase()}/`;

  for (const [id, media] of Object.entries(product.pdp?.media ?? {})) {
    if (media.type !== "image" || media.source !== "storage" || media.mime_type !== webpMime || !galleryMediaId.test(id)) continue;
    const path = `${prefix}${id}`;
    const finalPath = `${path}.webp`;
    if (media.storage_key !== `${galleryBucket}/${finalPath}`) continue;

    const existing = await storedImageDimensions(gallery, finalPath);
    if (existing) {
      Object.assign(media, existing);
      continue;
    }

    const { data: original, error: downloadError } = await staging.download(path);
    if (downloadError) {
      if (!isMissing(downloadError)) throw downloadError;
      // Another save may have completed the upload and deleted the staged original.
      Object.assign(media, await storedImageDimensions(gallery, finalPath));
      continue;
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

    const { error: cleanupError } = await staging.remove([path]);
    if (cleanupError) console.error("Product MCP gallery staging cleanup error", cleanupError);
  }
}
