import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { buildShrineFiles, shrineReleasePath, shrineSourceBucket, shrineSourceObject, shrineSourcePath } from "../lib/shopify/shrine/release.mjs";
import { readTheme, readThemeArchive, writeThemeArchive } from "../lib/shopify/shrine/source.mjs";
import { checkShrineArchive } from "./check-shrine.mjs";

const root = resolve(import.meta.dirname, "..");
const envPath = join(root, ".env.local");
const localSource = join(root, shrineSourcePath);

async function downloadSource() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) {
    throw new Error("Configura NEXT_PUBLIC_SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY para compilar el tema de Shopify.");
  }
  const admin = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(20_000) }) },
  });
  const { data, error } = await admin.storage.from(shrineSourceBucket).download(shrineSourceObject);
  if (!data || error) throw new Error(`No se pudo leer el ZIP original en ${shrineSourceBucket}/${shrineSourceObject}.`);
  return readThemeArchive(new Uint8Array(await data.arrayBuffer()));
}

async function run() {
  if (existsSync(envPath)) process.loadEnvFile(envPath);
  const theme = !process.env.VERCEL_ENV && existsSync(localSource)
    ? readTheme(localSource)
    : await downloadSource();

  const files = await buildShrineFiles(theme);
  const zip = await writeThemeArchive(theme, files, join(root, shrineReleasePath),
    (bytes) => checkShrineArchive(theme, bytes, Object.keys(files)));
  const version = createHash("sha256").update(zip).digest("hex").slice(0, 12);
  console.log(`Tema de Shopify preparado · ${version} · ${zip.byteLength} bytes`);
}

run().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
