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
const THEMES = /* GraphQL */ `
  query DropFlexTemplateThemes($markers: [String!]!) {
    themes(first: 50, roles: [MAIN, UNPUBLISHED]) {
      nodes {
        id name role processing processingFailed
        files(first: 2, filenames: $markers) { nodes { filename } }
      }
    }
  }
`;
const THEME_FILES = /* GraphQL */ `
  query DropFlexTemplateFiles($id: ID!, $names: [String!]!, $count: Int!) {
    theme(id: $id) {
      role processing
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
const TEMPLATE = "templates/product.dropflex.json";
const SHRINE_MARKER = "sections/enri-barra-urgencia.liquid";

type Shop = NonNullable<Awaited<ReturnType<typeof shopifyConnection>>>;
type ThemeFile = {
  filename: string;
  checksumMd5?: string | null;
  body: { content?: string; contentBase64?: string; url?: string } | null;
};
type ThemeRole = "MAIN" | "UNPUBLISHED";
type ThemeTarget = { shop: string; themeId: string; role: ThemeRole; version: string };
type StoreTheme = {
  id: string;
  name: string;
  role: ThemeRole;
  processing: boolean;
  processingFailed: boolean;
  files: { nodes: { filename: string }[] };
};
type ThemeFiles = { theme: { role: string; processing: boolean; files: { nodes: ThemeFile[] } } | null };
type CurrentTemplate = { kind: "current"; themeName: string; role: ThemeRole; shop: string };
export type TemplateStatus =
  | { kind: "none" }
  | CurrentTemplate
  | { kind: "setup"; activeTheme: string | null; shop: string; processing: boolean }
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

async function storeThemes(query: ThemeQuery) {
  const { themes } = await query<{ themes: { nodes: StoreTheme[] } }>(THEMES, { markers: [SHRINE_MARKER, TEMPLATE] });
  return themes.nodes;
}

async function templatePlan(query: ThemeQuery, theme: StoreTheme, signal: AbortSignal) {
  const names = [...themeSourceFiles, ...optionalThemeSourceFiles];
  const { theme: remote } = await query<ThemeFiles>(THEME_FILES, { id: theme.id, names, count: names.length });
  if (!remote || remote.role !== theme.role || remote.processing) return null;

  const source = new Set(remote.files.nodes.map((file) => file.filename));
  if (themeSourceFiles.some((filename) => !source.has(filename))) return null;
  const bodies = new Map(await Promise.all(remote.files.nodes.map(async (file) =>
    [file.filename, await fileContent(file, signal)] as const)));

  let files: Record<string, string>;
  try {
    files = adaptTheme(themeFromFiles((filename: string) => bodies.get(filename)!), { preserveTracking: true });
  } catch {
    throw new TemplateSyncError(`El tema ${theme.name} tiene cambios incompatibles con el template de DropFlex.`);
  }
  for (const name of ["description", "support"]) {
    files[`snippets/df-shrine-${name}.liquid`] = await readFile(
      join(process.cwd(), "lib", "shopify", "shrine", "liquid", `${name}.liquid`), "utf8",
    );
  }
  return { theme, files, sourceLayout: bodies.get(LAYOUT)!, version: templateRevision(files) };
}

function themePriority(theme: StoreTheme) {
  if (theme.role === "MAIN") return 0;
  if (theme.files.nodes.some(({ filename }) => filename === TEMPLATE)) return 1;
  return 2;
}

async function selectTemplate(query: ThemeQuery, signal: AbortSignal) {
  const themes = await storeThemes(query);
  const candidates = themes.filter((theme) =>
    !theme.processing && !theme.processingFailed &&
    theme.files.nodes.some(({ filename }) => filename === SHRINE_MARKER),
  ).sort((first, second) => themePriority(first) - themePriority(second));
  for (const theme of candidates) {
    const plan = await templatePlan(query, theme, signal);
    if (plan) return { plan, themes };
  }
  return { plan: null, themes };
}

async function compareTheme(query: ThemeQuery, target: StoreTheme, files: Record<string, string>, signal: AbortSignal) {
  const missingOrChanged: string[] = [];
  let installed = false;
  const names = Object.keys(files);
  for (let start = 0; start < names.length; start += MAX_FILES) {
    const batch = names.slice(start, start + MAX_FILES);
    const { theme } = await query<ThemeFiles>(
      THEME_FILES, { id: target.id, names: batch, count: batch.length },
    );
    if (theme?.role !== target.role || theme.processing) {
      throw new TemplateSyncError("El estado del tema cambió. Vuelve a comprobar la actualización.");
    }
    const remote = new Map(theme.files.nodes.map((file) => [file.filename, file]));
    installed ||= remote.has(TEMPLATE);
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
  const { plan, themes } = await selectTemplate(query, signal);
  if (!plan) {
    return {
      kind: "setup", shop: shop.shop_domain,
      activeTheme: themes.find(({ role }) => role === "MAIN")?.name ?? null,
      processing: themes.some(({ name, processing, processingFailed }) =>
        processing && !processingFailed && /shrine|dropflex/i.test(name)),
    };
  }
  const { theme, files, version } = plan;
  const { installed, missingOrChanged } = await compareTheme(query, theme, files, signal);
  const target = { shop: shop.shop_domain, themeName: theme.name, role: theme.role };
  if (!missingOrChanged.length) return { kind: "current", ...target };
  return {
    kind: "available", installed, themeId: theme.id, version, ...target,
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

export async function pushShopifyTemplate(userId: string, expected: ThemeTarget): Promise<CurrentTemplate> {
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
    const { plan } = await selectTemplate(query, signal);
    if (!plan || plan.theme.id !== expected.themeId || plan.theme.role !== expected.role || plan.version !== expected.version) {
      throw new TemplateSyncError("Cambió el tema o hay otra versión. Comprueba el aviso antes de volver a enviar.");
    }

    const { theme: target, files } = plan;
    const current = { kind: "current" as const, themeName: target.name, role: target.role, shop: shop.shop_domain };
    const { missingOrChanged } = await compareTheme(query, target, files, signal);
    if (!missingOrChanged.length) return current;

    // Shopify validates templates against their sections. Send their dependencies first.
    const dependencies = missingOrChanged.filter((filename) => filename !== LAYOUT && !filename.endsWith(".json"));
    const templates = missingOrChanged.filter((filename) => filename.endsWith(".json"));
    await writeThemeFiles(query, target.id, files, dependencies, signal);
    await writeThemeFiles(query, target.id, files, templates, signal);
    if (missingOrChanged.includes(LAYOUT)) {
      // Preserve a concurrent change from the Shopify theme editor.
      const { theme } = await query<ThemeFiles>(
        THEME_FILES, { id: target.id, names: [LAYOUT], count: 1 },
      );
      const layout = theme?.files.nodes[0];
      if (theme?.role !== target.role || theme.processing || !layout || await fileContent(layout, signal) !== plan.sourceLayout) {
        throw new TemplateSyncError("El diseño cambió en Shopify durante el envío. Comprueba el aviso y vuelve a intentar.");
      }
      await writeThemeFiles(query, target.id, files, [LAYOUT], signal);
    }
    const confirmed = await compareTheme(query, target, files, signal);
    if (confirmed.missingOrChanged.length) {
      throw new TemplateSyncError("Shopify aún no confirma todos los archivos. Comprueba el estado antes de reintentar.");
    }
    return current;
  });
}
