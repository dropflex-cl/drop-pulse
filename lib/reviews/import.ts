import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { after } from "next/server";
import sharp from "sharp";
import { databaseError, integrationAdmin } from "@/lib/integrations/store";
import { escapeHtml } from "@/lib/shopify/shrine/values.mjs";
import {
  AE_PAGE_SIZE, REVIEW_IMPORT_MAX, REVIEW_MAX_PAGES, extractItemId, parseFeedbackPage,
  parseFilterCount, parseStats, parseTotalPages, passesFilters, type ImportFilters, type ReviewDraft,
} from "./aliexpress";
import {
  ALIEXPRESS_REVIEW_PREFIX, REVIEW_PHOTOS_BUCKET, ReviewImportError, type ReviewImportInput, type ReviewImportJob,
} from "./contract";
import { fetchFeedbackPage, fetchPhoto, resolveShortLink } from "./fetch";

type Db = ReturnType<typeof integrationAdmin>;
const JOB_COLUMNS = "id,status,step,read_count,total_count,imported_count,skipped_count,source_average,source_total,source_photo_total,partial,error_code";
const BATCH_SIZE = 5;
const STALE_MS = 5 * 60_000;

async function ownedProduct(db: Db, userId: string, productId: string) {
  const { data, error } = await db.from("products").select("id").eq("id", productId).eq("user_id", userId).maybeSingle();
  if (error) databaseError("Leer el producto", error);
  if (!data) throw new ReviewImportError("not_found");
}

async function expireImport(db: Db, productId: string) {
  const before = new Date(Date.now() - STALE_MS).toISOString();
  const { error } = await db.from("review_imports").update({ status: "failed", error_code: "interrupted" })
    .eq("product_id", productId).eq("status", "running").lt("created_at", before);
  if (error) databaseError("Cerrar la importación interrumpida", error);
}

async function latestImport(db: Db, productId: string): Promise<ReviewImportJob | null> {
  const { data, error } = await db.from("review_imports").select(JOB_COLUMNS).eq("product_id", productId)
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (error) databaseError("Leer la importación", error);
  return data as ReviewImportJob | null;
}

export async function getReviewImport(userId: string, productId: string) {
  const db = integrationAdmin();
  const { data, error } = await db.from("products")
    .select(`id,review_imports(${JOB_COLUMNS},created_at)`)
    .eq("id", productId).eq("user_id", userId)
    .order("created_at", { referencedTable: "review_imports", ascending: false })
    .limit(1, { referencedTable: "review_imports" }).maybeSingle();
  if (error) databaseError("Leer la importación", error);
  if (!data) throw new ReviewImportError("not_found");

  const latest = data.review_imports[0];
  if (!latest) return null;
  const { created_at, ...job } = latest;
  if (job.status !== "running" || Date.parse(created_at) >= Date.now() - STALE_MS) return job as ReviewImportJob;

  // The worker may have finished between the read and the conditional update.
  await expireImport(db, productId);
  return latestImport(db, productId);
}

export async function startReviewImport(userId: string, input: ReviewImportInput) {
  const db = integrationAdmin();
  await ownedProduct(db, userId, input.product_id);
  await expireImport(db, input.product_id);
  const { data, error } = await db.from("review_imports").insert({ product_id: input.product_id })
    .select(JOB_COLUMNS).single();
  if (error?.code === "23505") {
    const job = await latestImport(db, input.product_id);
    if (job) return { job, created: false };
  }
  if (error) databaseError("Iniciar la importación", error);
  const job = data as ReviewImportJob;
  after(() => runImport(db, userId, job.id, input));
  return { job, created: true };
}

async function patch(db: Db, id: string, changes: Partial<ReviewImportJob> & { source_item_id?: string }) {
  const { error } = await db.from("review_imports").update(changes).eq("id", id).eq("status", "running");
  if (error) databaseError("Actualizar la importación", error);
}

async function readListing(db: Db, jobId: string, itemId: string, filters: ImportFilters, signal: AbortSignal) {
  const first = await fetchFeedbackPage(itemId, 1, filters.photosOnly, signal);
  if (first === null) throw new ReviewImportError("unavailable");

  const stats = parseStats(first);
  const reviews = parseFeedbackPage(first);
  const count = parseFilterCount(first, filters.photosOnly);
  if (reviews.length === 0) {
    if (stats.totalReviews === 0) throw new ReviewImportError("no_reviews");
    if (filters.photosOnly && count === 0 && (stats.totalReviews ?? 0) > 0) throw new ReviewImportError("no_matches");
    throw new ReviewImportError("unavailable");
  }

  const pages = Math.min(parseTotalPages(first), REVIEW_MAX_PAGES);
  const total = Math.max(reviews.length, Math.min(count ?? pages * AE_PAGE_SIZE, REVIEW_MAX_PAGES * AE_PAGE_SIZE));
  await patch(db, jobId, {
    source_item_id: itemId, source_average: stats.avgRating, source_total: stats.totalReviews,
    source_photo_total: stats.photoReviews, read_count: reviews.length, total_count: total,
  });

  let partial = false;
  for (let page = 2; page <= pages; page++) {
    await delay(400, undefined, { signal });
    const payload = await fetchFeedbackPage(itemId, page, filters.photosOnly, signal);
    const next = parseFeedbackPage(payload);
    if (!next.length) {
      partial = true;
      break;
    }
    reviews.push(...next);
    await patch(db, jobId, { read_count: Math.min(reviews.length, total) });
  }

  const unique = new Map<string, ReviewDraft>();
  for (const review of reviews) {
    if (passesFilters(review, filters) && !unique.has(review.externalId)) unique.set(review.externalId, review);
  }
  return { reviews: [...unique.values()], partial };
}

function reviewId(externalId: string) {
  return ALIEXPRESS_REVIEW_PREFIX + createHash("sha256").update(externalId).digest("hex").slice(0, 32);
}

async function existingReviews(db: Db, productId: string, drafts: ReviewDraft[]) {
  const ids = drafts.map((draft) => reviewId(draft.externalId));
  const known = new Set<string>();
  for (let offset = 0; offset < ids.length; offset += 50) {
    const { data, error } = await db.from("product_reviews").select("id").eq("product_id", productId)
      .in("id", ids.slice(offset, offset + 50));
    if (error) databaseError("Leer reseñas existentes", error);
    for (const row of data) known.add(row.id);
  }
  return known;
}

async function copyPhoto(db: Db, prefix: string, url: string, signal: AbortSignal) {
  try {
    const bytes = await fetchPhoto(url, signal);
    if (!bytes) return null;
    const image = sharp(bytes, { limitInputPixels: 32_000_000 });
    const { format } = await image.metadata();
    if (!format || !["jpeg", "png", "webp", "gif"].includes(format)) return null;
    const { data, info } = await image.autoOrient().resize({
      width: 1600, height: 1600, fit: "inside", withoutEnlargement: true,
    }).webp({ quality: 86, smartSubsample: true }).toBuffer({ resolveWithObject: true });
    signal.throwIfAborted();
    const id = `review-photo-${randomUUID()}`;
    const storageKey = `${prefix}/${id}.webp`;
    const { error } = await db.storage.from(REVIEW_PHOTOS_BUCKET).upload(storageKey, data, { contentType: "image/webp" });
    if (error) return null;
    return { id, storage_key: storageKey, width: info.width, height: info.height };
  } catch {
    return null;
  }
}

export function reviewBodyHtml(body: string | null) {
  if (body === null) return null;
  return "<p>" + escapeHtml(body) + "</p>";
}

async function prepareReview(db: Db, prefix: string, draft: ReviewDraft, filters: ImportFilters, signal: AbortSignal) {
  const photos = (await Promise.all(draft.photoUrls.map((url) => copyPhoto(db, prefix, url, signal)))).filter((photo) => photo !== null);
  const body = filters.translate ? draft.bodyTranslated ?? draft.bodyOriginal : draft.bodyOriginal ?? draft.bodyTranslated;
  if ((!body || filters.photosOnly) && !photos.length) return null;
  return {
    id: reviewId(draft.externalId), author: draft.author, rating: draft.rating, body_html: reviewBodyHtml(body),
    date: draft.reviewedAt ? `${draft.reviewedAt}T00:00:00Z` : null,
    external_id: draft.externalId, body_original: draft.bodyOriginal, body_translated: draft.bodyTranslated,
    buyer_country: draft.country, variant: draft.variant, helpful_count: draft.helpfulCount, photos,
  };
}

async function removePhotos(db: Db, paths: string[]) {
  if (!paths.length) return;
  const { error } = await db.storage.from(REVIEW_PHOTOS_BUCKET).remove(paths);
  if (error) console.error("Could not remove unlinked review photos");
}

async function runImport(db: Db, userId: string, jobId: string, input: ReviewImportInput) {
  const signal = AbortSignal.timeout(245_000);
  const filters: ImportFilters = { minRating: input.min_rating, photosOnly: input.photos_only, translate: input.translate };
  const productId = input.product_id;
  try {
    const itemId = extractItemId(input.url) ?? await resolveShortLink(input.url, signal);
    if (!itemId) throw new ReviewImportError("short_link");
    const { reviews, partial } = await readListing(db, jobId, itemId, filters, signal);
    if (!reviews.length) throw new ReviewImportError(partial ? "unavailable" : "no_matches");

    const known = await existingReviews(db, productId, reviews);
    const fresh = reviews.filter((draft) => !known.has(reviewId(draft.externalId))).slice(0, REVIEW_IMPORT_MAX);
    await patch(db, jobId, { step: "saving", read_count: 0, total_count: fresh.length, skipped_count: known.size, partial });

    let imported = 0;
    let duplicates = known.size;
    const prefix = `${userId}/${productId}`;
    for (let offset = 0; offset < fresh.length; offset += BATCH_SIZE) {
      signal.throwIfAborted();
      const batch = fresh.slice(offset, offset + BATCH_SIZE);
      const prepared = (await Promise.all(batch.map((draft) => prepareReview(db, prefix, draft, filters, signal))))
        .filter((review) => review !== null);
      const { data, error } = await db.rpc("save_imported_reviews", {
        p_import_id: jobId, p_reviews: prepared, p_read_count: offset + batch.length,
      });
      if (error) {
        // An SQL error confirms rollback. A lost connection may have committed the batch.
        if (/^[A-Z0-9]{5}$/.test(error.code)) await removePhotos(db, prepared.flatMap((review) => review.photos.map((photo) => photo.storage_key)));
        databaseError("Guardar reseñas importadas", error);
      }
      const saved = new Set<string>(data);
      imported += saved.size;
      duplicates += prepared.length - saved.size;
      await removePhotos(db, prepared.filter((review) => !saved.has(review.id)).flatMap((review) => review.photos.map((photo) => photo.storage_key)));
      signal.throwIfAborted();
    }

    if (!imported && !duplicates) throw new ReviewImportError(partial ? "unavailable" : "no_matches");
    await patch(db, jobId, { status: "succeeded" });
  } catch (error) {
    const code = signal.aborted ? "interrupted" : error instanceof ReviewImportError ? error.code : "save_failed";
    if (code === "save_failed") console.error("Review import failed", jobId, error);
    await patch(db, jobId, { status: "failed", error_code: code })
      .catch((failure) => console.error("Could not close review import", jobId, failure));
  }
}
