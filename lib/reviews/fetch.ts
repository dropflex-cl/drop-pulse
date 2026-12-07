import "server-only";

import { setTimeout as delay } from "node:timers/promises";
import { buildFeedbackUrl, extractItemId, isAllowedImageUrl, marketplaceUrl, shortLink } from "./aliexpress";

const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
  "Accept-Language": "es-ES,es;q=0.9",
};

const PAGE_TIMEOUT = 10_000;
const PHOTO_TIMEOUT = 8_000;
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

export async function resolveShortLink(raw: string, deadline: AbortSignal): Promise<string | null> {
  let url = shortLink(raw);
  const signal = AbortSignal.any([deadline, AbortSignal.timeout(PAGE_TIMEOUT)]);
  for (let hop = 0; url && hop < 5; hop++) {
    try {
      const response = await fetch(url, { headers: HEADERS, redirect: "manual", cache: "no-store", signal });
      await response.body?.cancel();
      const location = response.headers.get("location");
      if (response.status < 300 || response.status >= 400 || !location) return null;
      const target = new URL(location, url).href;
      const id = extractItemId(target);
      if (id) return id;
      url = marketplaceUrl(target);
    } catch {
      return null;
    }
  }
  return null;
}

export async function fetchFeedbackPage(itemId: string, page: number, photosOnly: boolean, deadline: AbortSignal): Promise<unknown | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    deadline.throwIfAborted();
    try {
      const response = await fetch(buildFeedbackUrl({ itemId, page, photosOnly }), {
        headers: { ...HEADERS, Accept: "application/json, text/plain, */*", Referer: `https://es.aliexpress.com/item/${itemId}.html` },
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.any([deadline, AbortSignal.timeout(PAGE_TIMEOUT)]),
      });
      if (response.ok) return await response.json() as unknown;
      await response.body?.cancel();
    } catch {
      deadline.throwIfAborted();
    }
    if (attempt === 0) await delay(1_000, undefined, { signal: deadline });
  }
  return null;
}

export async function fetchPhoto(raw: string, deadline: AbortSignal): Promise<Buffer | null> {
  const signal = AbortSignal.any([deadline, AbortSignal.timeout(PHOTO_TIMEOUT)]);
  let url = raw;
  for (let hop = 0; hop < 4 && isAllowedImageUrl(url); hop++) {
    const response = await fetch(url, {
      headers: { Accept: "image/webp,image/jpeg,image/png" },
      redirect: "manual", cache: "no-store", signal,
    });
    const location = response.headers.get("location");
    if (response.status >= 300 && response.status < 400 && location) {
      await response.body?.cancel();
      url = new URL(location, url).href;
      continue;
    }
    if (!response.ok || !response.body || Number(response.headers.get("content-length")) > MAX_PHOTO_BYTES) {
      await response.body?.cancel();
      return null;
    }

    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return Buffer.concat(chunks, size);
        size += value.byteLength;
        if (size > MAX_PHOTO_BYTES) {
          await reader.cancel();
          return null;
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
  }
  return null;
}
