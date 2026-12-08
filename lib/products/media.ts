import "server-only";

import { randomUUID } from "node:crypto";
import type { integrationAdmin } from "@/lib/integrations/store";

const galleryBucket = "product-gallery";
export const galleryImageMaxBytes = 8 * 1024 * 1024;
export const galleryImageTypes = ["image/png", "image/jpeg", "image/webp"] as const;
const extension = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

export interface ProductImageUpload {
  product_id: string;
  mime_type: typeof galleryImageTypes[number];
  size_bytes: number;
}

export async function prepareProductImageUpload(db: ReturnType<typeof integrationAdmin>, userId: string, input: ProductImageUpload) {
  const { product_id, mime_type } = input;
  const { data: product, error: lookupError } = await db.from("products")
    .select("id").eq("id", product_id).eq("user_id", userId).maybeSingle();
  if (lookupError) throw new Error("Could not check product ownership for image upload");
  if (!product) return null;

  const mediaId = `gallery-${randomUUID()}`;
  const path = `${userId.toLowerCase()}/${product.id}/${mediaId}.${extension[mime_type]}`;
  const { data, error } = await db.storage.from(galleryBucket).createSignedUploadUrl(path, { upsert: false });
  if (error || !data) throw new Error("Could not sign product image upload");
  return {
    media_id: mediaId,
    upload_url: data.signedUrl,
    method: "PUT",
    headers: { "Content-Type": mime_type },
    media: { type: "image", source: "storage", storage_key: `${galleryBucket}/${path}`, mime_type },
  };
}
