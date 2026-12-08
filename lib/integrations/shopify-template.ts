import "server-only";

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { ConnectionError } from "./errors";
import { hasShopifyThemePermissions, refreshShopifyConnection, shopifyQuery, withShopifyLease } from "./shopify";
import { integrationToken, isExpired, shopifyConnection, shopifyIsConnected } from "./store";
import { themeFromFiles } from "@/lib/shopify/shrine/source.mjs";
import { adaptTheme, optionalThemeSourceFiles, themeSourceFiles } from "@/lib/shopify/shrine/theme.mjs";
import { templateRevision, themeFileMatches } from "@/lib/shopify/shrine/revision.mjs";

const FILE_BODY = /* GraphQL */ `
  body {
    ... on OnlineStoreThemeFileBodyText { content }
    ... on OnlineStoreThemeFileBodyBase64 { contentBase64 }
    ... on OnlineStoreThemeFileBodyUrl { url }
  }
`;
const ACTIVE_THEME = /* GraphQL */ `
  query DropFlexTemplateSource($names: [String!]!, $count: Int!) {
    themes(first: 1, roles: [MAIN]) {
      nodes {
        id name
        files(first: $count, filenames: $names) { nodes { filename ${FILE_BODY} } }
      }
    }
  }
`;
const THEME_FILES = /* GraphQL */ `
  query DropFlexTemplateFiles($id: ID!, $names: [String!]!, $count: Int!) {
    theme(id: $id) {
      role
      files(first: $count, filenames: $names) { nodes { filename checksumMd5 ${FILE_BODY} } }
    }
  }
`;
const WRITE_FILES = /* GraphQL */ `
  mutation DropFlexWriteTemplate($id: ID!, $files: [OnlineStoreThemeFilesUpsertFileInput!]!) {
    themeFilesUpsert(themeId: $id, files: $files) {
      job { id }
      userErrors { message }
    }
  }
`;
const JOB = /* GraphQL */ `query DropFlexTemplateJob($id: ID!) { job(id: $id) { done } }`;
const MAX_FILES = 50;
const LAYOUT = "layout/theme.liquid";

type Shop = NonNullable<Awaited<ReturnType<typeof shopifyConnection>>>;
type ThemeFile = {
  filename: string;
  checksumMd5?: string | null;
  body: { content?: string; contentBase64?: string; url?: string } | null;
};
type ThemeTarget = { shop: string; themeId: string; version: string };
export type TemplateStatus =
  | { kind: "none" | "current" }
  | { kind: "permissions"; shop: string }
  | ({ kind: "available"; themeName: string; installed: boolean } & ThemeTarget);

export class TemplateSyncError extends Error {}

async function fileContent(file: ThemeFile, signal: AbortSignal) {
  if (typeof file.body?.content === "string") return file.body.content;
  if (typeof file.body?.contentBase64 === "string") return Buffer.from(file.body.contentBase64, "base64").toString("utf8");
  if (file.body?.url) {
    const url = new URL(file.body.url);
    const hosts = ["cdn.shopify.com", "cdn.shopifycdn.net", "storage.googleapis.com"];
    if (url.protocol === "https:" && !url.username && !url.password && !url.port &&
      (hosts.includes(url.hostname) || url.hostname.endsWith(".storage.googleapis.com"))) {
      const response = await fetch(url, { redirect: "error", cache: "no-store", signal });
      if (response.ok) return response.text();
    }
  }
  throw new TemplateSyncError("No pudimos leer todos los archivos del tema de Shopify.");
}

function themeQuery(shop: Shop, token: string, signal: AbortSignal) {
  return <T>(query: string, variables: Record<string, unknown>) =>
    shopifyQuery<T>(shop.shop_domain, token, query, variables, signal);
}

type ThemeQuery = ReturnType<typeof themeQuery>;

async function templatePlan(query: ThemeQuery, signal: AbortSignal) {
  const names = [...themeSourceFiles, ...optionalThemeSourceFiles];
  const { themes } = await query<{
    themes: { nodes: { id: string; name: string; files: { nodes: ThemeFile[] } }[] };
  }>(ACTIVE_THEME, { names, count: names.length });
  const theme = themes.nodes[0];
  if (!theme) return null;

  const source = new Map(theme.files.nodes.map((file) => [file.filename, file]));
  if (themeSourceFiles.some((filename) => !source.has(filename))) return null;
  const bodies = new Map(await Promise.all(theme.files.nodes.map(async (file) =>
    [file.filename, await fileContent(file, signal)] as const)));

  let files: Record<string, string>;
  try {
    files = adaptTheme(themeFromFiles((filename: string) => bodies.get(filename)!), { preserveTracking: true });
  } catch {
    throw new TemplateSyncError("El tema activo tiene cambios incompatibles con el template de DropFlex.");
  }
  for (const name of ["description", "support"]) {
    files[`snippets/df-shrine-${name}.liquid`] = await readFile(
      join(process.cwd(), "lib", "shopify", "shrine", "liquid", `${name}.liquid`), "utf8",
    );
  }
  return { id: theme.id, name: theme.name, files, sourceLayout: bodies.get(LAYOUT)!, version: templateRevision(files) };
}

async function compareTheme(query: ThemeQuery, id: string, files: Record<string, string>, signal: AbortSignal) {
  const missingOrChanged: string[] = [];
  let installed = false;
  const names = Object.keys(files);
  for (let start = 0; start < names.length; start += MAX_FILES) {
    const batch = names.slice(start, start + MAX_FILES);
    const { theme } = await query<{ theme: { role: string; files: { nodes: ThemeFile[] } } | null }>(
      THEME_FILES, { id, names: batch, count: batch.length },
    );
    if (theme?.role !== "MAIN") throw new TemplateSyncError("El tema activo cambió. Vuelve a comprobar la actualización.");
    const remote = new Map(theme.files.nodes.map((file) => [file.filename, file]));
    installed ||= remote.has("templates/product.dropflex.json");
    const matches = await Promise.all(batch.map(async (name) => {
      const file = remote.get(name);
      if (!file || themeFileMatches(name, files[name], file)) return Boolean(file);
      return themeFileMatches(name, files[name], { ...file, content: await fileContent(file, signal) });
    }));
    missingOrChanged.push(...batch.filter((_, index) => !matches[index]));
  }
  return { installed, missingOrChanged };
}

async function shopToken(userId: string) {
  let shop = await shopifyConnection(userId);
  if (!shop || !shopifyIsConnected(shop)) return null;
  if (isExpired(shop.token_expires_at, 30_000)) {
    const domain = shop.shop_domain;
    await refreshShopifyConnection(userId, domain);
    shop = await shopifyConnection(userId);
    if (!shop || !shopifyIsConnected(shop) || shop.shop_domain !== domain) return null;
  }
  const token = await integrationToken("shopify", userId);
  if (!token) throw new ConnectionError("expired");
  return { shop, token };
}

export async function shopifyTemplateStatus(userId: string): Promise<TemplateStatus> {
  const connection = await shopToken(userId);
  if (!connection) return { kind: "none" };
  const { shop, token } = connection;
  if (!hasShopifyThemePermissions(shop.scopes)) return { kind: "permissions", shop: shop.shop_domain };

  const signal = AbortSignal.timeout(25_000);
  const query = themeQuery(shop, token, signal);
  const plan = await templatePlan(query, signal);
  if (!plan) return { kind: "none" };
  const { installed, missingOrChanged } = await compareTheme(query, plan.id, plan.files, signal);
  if (!missingOrChanged.length) return { kind: "current" };
  return {
    kind: "available", installed, shop: shop.shop_domain, themeId: plan.id, themeName: plan.name, version: plan.version,
  };
}

async function writeThemeFiles(query: ThemeQuery, id: string, files: Record<string, string>, names: string[], signal: AbortSignal) {
  for (let start = 0; start < names.length; start += MAX_FILES) {
    const batch = names.slice(start, start + MAX_FILES);
    const { themeFilesUpsert } = await query<{
      themeFilesUpsert: { job: { id: string } | null; userErrors: { message: string }[] };
    }>(WRITE_FILES, {
      id,
      files: batch.map((filename) => ({ filename, body: { type: "TEXT", value: files[filename] } })),
    });
    const message = themeFilesUpsert.userErrors[0]?.message;
    if (message) throw new TemplateSyncError(`Shopify rechazó la actualización. ${message}`);
    if (!themeFilesUpsert.job) continue;

    const jobId = themeFilesUpsert.job.id;
    for (;;) {
      const { job } = await query<{ job: { done: boolean } | null }>(JOB, { id: jobId });
      if (!job) throw new TemplateSyncError("Shopify aún no confirma el envío. Comprueba el estado antes de reintentar.");
      if (job.done) break;
      await delay(2_000, undefined, { signal });
    }
  }
}

export async function pushShopifyTemplate(userId: string, expected: ThemeTarget) {
  const connection = await shopToken(userId);
  if (!connection || connection.shop.shop_domain !== expected.shop) throw new ConnectionError("expired");

  return withShopifyLease(userId, expected.shop, async () => {
    const signal = AbortSignal.timeout(55_000);
    const shop = await shopifyConnection(userId);
    if (!shop || !shopifyIsConnected(shop) || shop.shop_domain !== expected.shop ||
      shop.connected_at !== connection.shop.connected_at || shop.shop_gid !== connection.shop.shop_gid) {
      throw new ConnectionError("expired");
    }
    if (!hasShopifyThemePermissions(shop.scopes)) throw new ConnectionError("permissions");
    const token = await integrationToken("shopify", userId);
    if (!token) throw new ConnectionError("expired");

    const query = themeQuery(shop, token, signal);
    const plan = await templatePlan(query, signal);
    if (!plan || plan.id !== expected.themeId || plan.version !== expected.version) {
      throw new TemplateSyncError("Cambió el tema o hay otra versión. Comprueba el aviso antes de volver a enviar.");
    }

    const { missingOrChanged } = await compareTheme(query, plan.id, plan.files, signal);
    if (!missingOrChanged.length) return;

    // Shopify validates templates against their sections. Send their dependencies first.
    const dependencies = missingOrChanged.filter((filename) => filename !== LAYOUT && !filename.endsWith(".json"));
    const templates = missingOrChanged.filter((filename) => filename.endsWith(".json"));
    await writeThemeFiles(query, plan.id, plan.files, dependencies, signal);
    await writeThemeFiles(query, plan.id, plan.files, templates, signal);
    if (missingOrChanged.includes(LAYOUT)) {
      // Preserve a concurrent change from the Shopify theme editor.
      const { theme } = await query<{ theme: { role: string; files: { nodes: ThemeFile[] } } | null }>(
        THEME_FILES, { id: plan.id, names: [LAYOUT], count: 1 },
      );
      const layout = theme?.files.nodes[0];
      if (theme?.role !== "MAIN" || !layout || await fileContent(layout, signal) !== plan.sourceLayout) {
        throw new TemplateSyncError("El diseño cambió en Shopify durante el envío. Comprueba el aviso y vuelve a intentar.");
      }
      await writeThemeFiles(query, plan.id, plan.files, [LAYOUT], signal);
    }
    const confirmed = await compareTheme(query, plan.id, plan.files, signal);
    if (confirmed.missingOrChanged.length) {
      throw new TemplateSyncError("Shopify aún no confirma todos los archivos. Comprueba el estado antes de reintentar.");
    }
  });
}
