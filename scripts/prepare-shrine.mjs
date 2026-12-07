import { readFile, mkdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { resolve, join } from "node:path";
import { parseArgs } from "node:util";
import { createClient } from "@supabase/supabase-js";
import { readTheme, writeThemeArchive } from "../lib/shopify/shrine/source.mjs";
import { adaptTheme } from "../lib/shopify/shrine/theme.mjs";
import { buildProductPayload, validator } from "../lib/shopify/shrine/payload.mjs";
import { keys, namespace } from "../lib/shopify/shrine/values.mjs";

const root = resolve(import.meta.dirname, "..");
const readJson = async (path) => JSON.parse(await readFile(path, "utf8"));
const options = {
  theme: { type: "string" },
  out: { type: "string" },
  document: { type: "string" },
  "product-id": { type: "string" },
  "owner-id": { type: "string" },
  "file-refs": { type: "string" },
  sample: { type: "boolean" },
};
const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

async function loadProduct(productId, ownerId) {
  if (!uuid.test(productId) || !uuid.test(ownerId ?? "")) throw new Error("Usa IDs UUID en --product-id y --owner-id.");
  const envPath = join(root, ".env.local");
  if (existsSync(envPath)) process.loadEnvFile(envPath);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) throw new Error("Configura NEXT_PUBLIC_SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY para leer Supabase.");
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const visible = await client.from("products").select("id").eq("id", productId).eq("user_id", ownerId).maybeSingle();
  if (visible.error) throw new Error("No se pudo consultar el producto en Supabase: " + visible.error.message);
  if (!visible.data) throw new Error("No se encontró el producto para ese propietario.");
  const result = await client.rpc("get_product_document", { p_product_id: productId });
  if (result.error) throw new Error("No se pudo construir la ficha en Supabase: " + result.error.message);
  if (!result.data || result.data.user_id !== ownerId) throw new Error("El producto ya no está disponible para ese propietario.");
  return result.data;
}

function definitions() {
  return Object.entries(keys).map(([name, key]) => ({
    namespace, key, name: "DropFlex Shrine · " + name,
    type: name === "document" ? "json" : "list.file_reference",
    ownerType: "PRODUCT",
    access: { storefront: "PUBLIC_READ" },
  }));
}

async function run() {
  const { values } = parseArgs({ options });
  const sources = [values.document, values.sample, values["product-id"]].filter(Boolean);
  if (sources.length > 1 || (values["owner-id"] && !values["product-id"])) {
    throw new Error("Elige una fuente con --sample, --document o --product-id acompañado de --owner-id.");
  }
  if (values["file-refs"] && sources.length === 0) throw new Error("--file-refs requiere una ficha de producto.");
  const archive = values.theme ?? join(root, "../documentation/ShrineEnry/ShrineEnry-PRO.zip");
  const out = resolve(values.out ?? join(root, ".shopify-build"));
  const theme = readTheme(archive);
  const output = adaptTheme(theme);
  for (const name of ["description", "support"]) output["snippets/df-shrine-" + name + ".liquid"] =
    await readFile(join(root, "lib/shopify/shrine/liquid", name + ".liquid"), "utf8");
  let plan;
  if (sources.length) {
    const contract = await readJson(join(root, "docs/product.json"));
    const product = values["product-id"] ? await loadProduct(values["product-id"], values["owner-id"])
      : values.sample ? contract.examples[0] : await readJson(values.document);
    const validate = validator(contract);
    if (!validate(product)) throw new Error("La ficha incumple product.json:\n" + validate.errors
      .slice(0, 8).map((error) => (error.instancePath || "/") + " " + error.message).join("\n"));
    const fileGids = values["file-refs"] ? await readJson(values["file-refs"]) : {};
    if (fileGids === null || typeof fileGids !== "object" || Array.isArray(fileGids)) throw new Error("--file-refs requiere un objeto por ID de medio.");
    plan = buildProductPayload(product, theme, { fileGids, ownerId: values["owner-id"] });
  }
  await mkdir(out, { recursive: true, mode: 0o700 });
  const zipPath = join(out, "ShrineEnry-DropFlex.zip");
  await writeThemeArchive(theme, output, zipPath);
  await writeFile(join(out, "metafield-definitions.json"), JSON.stringify(definitions(), null, 2) + "\n");
  if (plan) {
    const path = join(out, values.sample ? "product-example.plan.json" : "product.plan.json");
    await writeFile(path, JSON.stringify(plan, null, 2) + "\n", { mode: 0o600 });
    console.log("Plan: " + path + " · " + plan.issues.length + " observaciones · " + plan.pending_media.length + " medios pendientes.");
  }
  console.log("Tema: " + zipPath + "\nTemplate: product.dropflex");
}

run().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
