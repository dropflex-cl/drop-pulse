import "server-only";

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { ConnectionError } from "./errors";
import { hasShopifyThemePermissions, refreshShopifyConnection, shopifyQuery, withShopifyLease } from "./shopify";
import { integrationToken, isExpired, shopifyConnection, shopifyIsConnected } from "./store";
import { prepareShrineUpdate, readShrineUpdateFiles, shrineReleasePath } from "@/lib/shopify/shrine/release.mjs";
import { themeLayoutPath as LAYOUT, themeSchemaPath, themeSettingsPath, themeTemplatePath as TEMPLATE } from "@/lib/shopify/shrine/theme.mjs";
import { themeFileMatches } from "@/lib/shopify/shrine/revision.mjs";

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
const STAGE_THEME = /* GraphQL */ `
  mutation DropFlexStageTheme($input: [StagedUploadInput!]!) {
    stagedUploadsCreate(input: $input) {
      stagedTargets { url resourceUrl parameters { name value } }
      userErrors { message }
    }
  }
`;
const CREATE_THEME = /* GraphQL */ `
  mutation DropFlexInstallTheme($name: String!, $source: URL!) {
    themeCreate(name: $name, source: $source, role: UNPUBLISHED) {
      theme { id }
      userErrors { message }
    }
  }
`;
const PUBLISH_THEME = /* GraphQL */ `
  mutation DropFlexPublishTheme($id: ID!) {
    themePublish(id: $id) {
      theme { id role }
      userErrors { message }
    }
  }
`;
const MAX_FILES = 50;
const SHRINE_MARKER = "sections/enri-barra-urgencia.liquid";
const THEME_NAME_PREFIX = "DropFlex ShrineEnry";
const INSTALLED_THEME_NAME = /^DropFlex ShrineEnry [a-f0-9]{16}$/;

type Shop = NonNullable<Awaited<ReturnType<typeof shopifyConnection>>>;
type ThemeFile = {
  filename: string;
  checksumMd5?: string | null;
  body: { content?: string; contentBase64?: string; url?: string } | null;
};
type ThemeRole = "MAIN" | "UNPUBLISHED";
type ThemeTarget = { shop: string; themeId: string; role: ThemeRole; version: string };
type ActiveTheme = { activeTheme: string | null; activeThemeId: string | null };
type VisibleTheme = { themeName: string } & ThemeTarget & ActiveTheme;
export type ThemePublication = Pick<ThemeTarget, "shop" | "themeId"> & Pick<ActiveTheme, "activeThemeId">;
type StoreTheme = {
  id: string;
  name: string;
  role: ThemeRole;
  processing: boolean;
  processingFailed: boolean;
  files: { nodes: { filename: string }[] };
};
type ThemeFiles = { theme: { role: string; processing: boolean; files: { nodes: ThemeFile[] } } | null };
type CurrentTemplate = { kind: "current" } & VisibleTheme;
export type TemplateStatus =
  | { kind: "none" }
  | CurrentTemplate
  | ({ kind: "setup"; shop: string; processing: boolean; version: string } & ActiveTheme)
  | { kind: "publishing" }
  | { kind: "permissions"; shop: string }
  | ({ kind: "available"; installed: boolean } & VisibleTheme);

export class TemplateSyncError extends Error {}
export class ThemePublicationStopped extends TemplateSyncError {}

async function readRelease() {
  let bytes: Buffer<ArrayBuffer>;
  try {
    bytes = await readFile(join(/*turbopackIgnore: true*/ process.cwd(), shrineReleasePath));
  } catch {
    throw new TemplateSyncError("El ZIP de ShrineEnry todavía no está disponible en el servidor.");
  }
  try {
    return { bytes, files: readShrineUpdateFiles(bytes), version: createHash("sha256").update(bytes).digest("hex") };
  } catch {
    throw new TemplateSyncError("El ZIP del servidor no contiene una versión válida del template de DropFlex.");
  }
}

let cachedRelease: ReturnType<typeof readRelease> | undefined;
function themeRelease() {
  if (process.env.NODE_ENV !== "production") return readRelease();
  return cachedRelease ??= readRelease().catch((error: unknown) => {
    cachedRelease = undefined;
    throw error;
  });
}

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
  return <T>(query: string, variables: Record<string, unknown>, options?: { retryServerErrors?: boolean }) =>
    shopifyQuery<T>(shop.shop_domain, token, query, variables, signal, options);
}

type ThemeQuery = ReturnType<typeof themeQuery>;

async function storeThemes(query: ThemeQuery) {
  const { themes } = await query<{ themes: { nodes: StoreTheme[] } }>(THEMES, { markers: [SHRINE_MARKER, TEMPLATE] });
  return themes.nodes;
}

function activeTheme(themes: StoreTheme[]): ActiveTheme {
  const active = themes.find(({ role }) => role === "MAIN");
  return { activeTheme: active?.name ?? null, activeThemeId: active?.id ?? null };
}

function assertActiveTheme(themes: StoreTheme[], expected: string | null) {
  if (activeTheme(themes).activeThemeId !== expected) {
    throw new ThemePublicationStopped("El tema activo cambió en Shopify. Revisa el aviso y vuelve a confirmar la publicación.");
  }
}

async function templatePlan(query: ThemeQuery, theme: StoreTheme, signal: AbortSignal) {
  if (!supportsTemplate(theme)) return null;
  const names = [LAYOUT, themeSettingsPath, themeSchemaPath];
  const { theme: remote } = await query<ThemeFiles>(THEME_FILES, { id: theme.id, names, count: names.length });
  if (!remote || remote.role !== theme.role || remote.processing) return null;

  const bodies = new Map(await Promise.all(remote.files.nodes.map(async (file) =>
    [file.filename, await fileContent(file, signal)] as const)));
  const sourceLayout = bodies.get(LAYOUT) ?? null;
  const settingsData = bodies.get(themeSettingsPath) ?? null;
  const release = await themeRelease();
  const settingsSchema = bodies.get(themeSchemaPath);
  if (!settingsSchema) throw new TemplateSyncError("No pudimos leer la configuración del tema en Shopify.");
  const files = prepareShrineUpdate(release.files, sourceLayout, settingsData, settingsSchema);
  return { theme, files, sourceLayout, settingsData, settingsSchema, version: release.version };
}

type TemplatePlan = NonNullable<Awaited<ReturnType<typeof templatePlan>>>;

function visibleTheme(shop: string, { theme, version }: TemplatePlan, active: ActiveTheme): VisibleTheme {
  return { shop, themeName: theme.name, role: theme.role, themeId: theme.id, version, ...active };
}

function isDropFlexTheme(theme: StoreTheme) {
  return INSTALLED_THEME_NAME.test(theme.name) ||
    theme.files.nodes.some(({ filename }) => filename === TEMPLATE);
}

function supportsTemplate(theme: StoreTheme) {
  return isDropFlexTheme(theme) || theme.files.nodes.some(({ filename }) => filename === SHRINE_MARKER);
}

function themePriority(theme: StoreTheme) {
  if (theme.role === "MAIN") return 0;
  return isDropFlexTheme(theme) ? 1 : 2;
}

async function selectTemplate(query: ThemeQuery, signal: AbortSignal) {
  const themes = await storeThemes(query);
  const candidates = themes.filter((theme) =>
    !theme.processing && !theme.processingFailed && supportsTemplate(theme),
  ).sort((first, second) => themePriority(first) - themePriority(second));
  for (const theme of candidates) {
    const plan = await templatePlan(query, theme, signal);
    if (plan) return { plan, themes };
  }
  return { plan: null, themes };
}

async function compareTheme(query: ThemeQuery, target: StoreTheme, files: Record<string, string>, signal: AbortSignal) {
  const missingOrChanged: string[] = [];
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
    const matches = await Promise.all(batch.map(async (name) => {
      const file = remote.get(name);
      if (!file || themeFileMatches(name, files[name], file)) return Boolean(file);
      return themeFileMatches(name, files[name], { ...file, content: await fileContent(file, signal) });
    }));
    missingOrChanged.push(...batch.filter((_, index) => !matches[index]));
  }
  return missingOrChanged;
}

export async function shopToken(userId: string) {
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
    const { version } = await themeRelease();
    return {
      kind: "setup", shop: shop.shop_domain, version,
      ...activeTheme(themes),
      processing: themes.some(({ name, processing, processingFailed }) =>
        processing && !processingFailed && /shrine|dropflex/i.test(name)),
    };
  }
  const { theme, files } = plan;
  const missingOrChanged = await compareTheme(query, theme, files, signal);
  const target = visibleTheme(shop.shop_domain, plan, activeTheme(themes));
  if (!missingOrChanged.length) return { kind: "current", ...target };
  return {
    kind: "available", installed: isDropFlexTheme(theme), ...target,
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

async function withTemplateShop<T>(
  userId: string,
  domain: string,
  run: (query: ThemeQuery, signal: AbortSignal) => Promise<T>,
) {
  const connection = await shopToken(userId);
  if (!connection || connection.shop.shop_domain !== domain) throw new ConnectionError("expired");

  return withShopifyLease(userId, domain, async () => {
    const signal = AbortSignal.timeout(55_000);
    const shop = await shopifyConnection(userId);
    if (!shop || !shopifyIsConnected(shop) || shop.shop_domain !== domain ||
      shop.connected_at !== connection.shop.connected_at || shop.shop_gid !== connection.shop.shop_gid) {
      throw new ConnectionError("expired");
    }
    if (!hasShopifyThemePermissions(shop.scopes)) throw new ConnectionError("permissions");
    const token = await integrationToken("shopify", userId);
    if (!token) throw new ConnectionError("expired");

    return run(themeQuery(shop, token, signal), signal);
  });
}

async function syncTemplate(query: ThemeQuery, plan: TemplatePlan, signal: AbortSignal) {
  const { theme: target, files } = plan;
  const missingOrChanged = await compareTheme(query, target, files, signal);
  if (!missingOrChanged.length) return;

  // Shopify validates templates against their sections. Send their dependencies first.
  const dependencies = missingOrChanged.filter((filename) => filename !== LAYOUT && !filename.endsWith(".json"));
  const templates = missingOrChanged.filter((filename) => filename.endsWith(".json") && !filename.startsWith("config/"));
  await writeThemeFiles(query, target.id, files, dependencies, signal);
  await writeThemeFiles(query, target.id, files, templates, signal);
  const guardedFiles = [
    [themeSchemaPath, plan.settingsSchema],
    [LAYOUT, plan.sourceLayout],
    [themeSettingsPath, plan.settingsData],
  ] as const;
  for (const [filename, source] of guardedFiles) {
    if (!missingOrChanged.includes(filename)) continue;
    // Preserve a concurrent change from the Shopify theme editor.
    const { theme } = await query<ThemeFiles>(
      THEME_FILES, { id: target.id, names: [filename], count: 1 },
    );
    const file = theme?.files.nodes[0];
    if (theme?.role !== target.role || theme.processing || (file ? await fileContent(file, signal) : null) !== source) {
      throw new TemplateSyncError("El diseño cambió en Shopify durante el envío. Comprueba el aviso y vuelve a intentar.");
    }
    await writeThemeFiles(query, target.id, files, [filename], signal);
  }
  const confirmed = await compareTheme(query, target, files, signal);
  if (confirmed.length) {
    throw new TemplateSyncError("Shopify aún no confirma todos los archivos. Comprueba el estado antes de reintentar.");
  }
}

export async function pushShopifyTemplate(userId: string, expected: ThemeTarget): Promise<CurrentTemplate> {
  return withTemplateShop(userId, expected.shop, async (query, signal) => {
    const { plan, themes } = await selectTemplate(query, signal);
    if (!plan || plan.theme.id !== expected.themeId || plan.theme.role !== expected.role || plan.version !== expected.version) {
      throw new TemplateSyncError("Cambió el tema o hay otra versión. Comprueba el aviso antes de volver a enviar.");
    }
    await syncTemplate(query, plan, signal);
    return { kind: "current", ...visibleTheme(expected.shop, plan, activeTheme(themes)) };
  });
}

type MutationErrors = { userErrors: { message: string }[] };

function shopifyError(payload: MutationErrors) {
  return payload.userErrors[0]?.message;
}

async function stageThemeArchive(query: ThemeQuery, name: string, zip: Blob, signal: AbortSignal) {
  const filename = name.replaceAll(" ", "-") + ".zip";
  const { stagedUploadsCreate: staged } = await query<{
    stagedUploadsCreate: MutationErrors & {
      stagedTargets: { url: string; resourceUrl: string; parameters: { name: string; value: string }[] }[];
    };
  }>(STAGE_THEME, {
    input: [{ resource: "FILE", filename, mimeType: "application/zip", httpMethod: "POST", fileSize: String(zip.size) }],
  });
  const upload = staged.stagedTargets[0];
  if (!upload?.url || !upload.resourceUrl || shopifyError(staged)) {
    throw new TemplateSyncError(shopifyError(staged) ?? "Shopify no pudo preparar la carga del tema.");
  }
  const url = new URL(upload.url);
  if (url.protocol !== "https:" || url.username || url.password || url.port ||
    !(url.hostname === "storage.googleapis.com" || url.hostname.endsWith(".storage.googleapis.com") ||
      url.hostname === "shopify-staged-uploads.s3.amazonaws.com")) {
    throw new TemplateSyncError("Shopify devolvió un destino de carga que DropFlex no reconoce.");
  }
  const form = new FormData();
  for (const parameter of upload.parameters) form.append(parameter.name, parameter.value);
  form.append("file", zip, filename);
  const response = await fetch(url, { method: "POST", body: form, signal, redirect: "error" });
  if (!response.ok) throw new TemplateSyncError("Shopify rechazó la carga del ZIP.");
  return upload.resourceUrl;
}

export async function installShopifyTheme(
  userId: string, shop: string, activeThemeId: string | null, expectedVersion: string,
): Promise<ThemePublication> {
  return withTemplateShop(userId, shop, async (query, signal) => {
    const { bytes, version } = await themeRelease();
    if (version !== expectedVersion) {
      throw new TemplateSyncError("Hay una versión nueva de ShrineEnry. Comprueba el aviso antes de instalar.");
    }
    const name = `${THEME_NAME_PREFIX} ${version.slice(0, 16)}`;
    const { plan, themes } = await selectTemplate(query, signal);
    assertActiveTheme(themes, activeThemeId);
    const existing = themes.find((theme) => theme.name === name && !theme.processingFailed);
    if (existing) return { shop, themeId: existing.id, activeThemeId };
    if (plan || themes.some((theme) => theme.processing && theme.name.startsWith(THEME_NAME_PREFIX))) {
      throw new TemplateSyncError("Ya hay un tema compatible en Shopify o una instalación en curso. Comprueba el aviso.");
    }

    const source = await stageThemeArchive(query, name, new Blob([bytes], { type: "application/zip" }), signal);
    const { themeCreate: created } = await query<{ themeCreate: MutationErrors & { theme: { id: string } | null } }>(
      CREATE_THEME, { name, source }, { retryServerErrors: false },
    );
    if (!created.theme || shopifyError(created)) {
      throw new TemplateSyncError(shopifyError(created) ?? "Shopify no confirmó la creación del tema.");
    }
    return { shop, themeId: created.theme.id, activeThemeId };
  });
}

export async function publishShopifyTheme(
  userId: string, expected: ThemePublication, approvedVersion?: string,
): Promise<CurrentTemplate | { kind: "publishing" }> {
  return withTemplateShop(userId, expected.shop, async (query, signal) => {
    const themes = await storeThemes(query);
    const target = themes.find((theme) => theme.id === expected.themeId);
    if (target?.processingFailed || !target) {
      throw new ThemePublicationStopped("Shopify no pudo procesar el tema. Revisa el ZIP e intenta instalarlo de nuevo.");
    }
    if (target.role !== "MAIN") assertActiveTheme(themes, expected.activeThemeId);
    if (target.processing) return { kind: "publishing" };

    const plan = await templatePlan(query, target, signal);
    if (!plan) throw new ThemePublicationStopped("El tema instalado no es compatible con ShrineEnry PRO.");
    if (approvedVersion && plan.version !== approvedVersion) {
      throw new ThemePublicationStopped("La versión del template cambió. Comprueba el aviso y vuelve a confirmar.");
    }
    const published = {
      kind: "current" as const,
      ...visibleTheme(expected.shop, plan, { activeTheme: target.name, activeThemeId: target.id }),
      role: "MAIN" as const,
    };
    if (target.role === "MAIN") return published;

    await syncTemplate(query, plan, signal);
    assertActiveTheme(await storeThemes(query), expected.activeThemeId);
    const { themePublish: result } = await query<{
      themePublish: MutationErrors & { theme: { id: string; role: string } | null };
    }>(PUBLISH_THEME, { id: target.id }, { retryServerErrors: false });
    if (shopifyError(result) || result.theme?.id !== target.id || result.theme.role !== "MAIN") {
      throw new TemplateSyncError(shopifyError(result) ?? "Shopify aún no confirma que el tema esté publicado.");
    }
    return published;
  });
}
