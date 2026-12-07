// El tema de DropFlex como «kit» (docs/spec-tema-shopify.md §4): sus archivos, cuáles son del
// comerciante (nunca se pisan al actualizar) y qué hay que subir para dejar una tienda al día.
// `planUpdate` es puro (con tests); `readKit` lee el tema del repo.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import KIT_HISTORY from "./kit-history.json";

/** Huellas de las versiones anteriores de los archivos del comerciante (scripts/kit-history.ts). */
export const kitHistory: Record<string, string[]> = KIT_HISTORY;

export const KIT_THEME = "DropPulse";
export const KIT_DIR = join(
  process.cwd(),
  "lib",
  "shopify",
  "themes",
  KIT_THEME,
);
const FOLDERS = [
  "assets",
  "blocks",
  "config",
  "layout",
  "locales",
  "sections",
  "snippets",
  "templates",
];

export interface KitFile {
  /** «sections/header.liquid». */
  path: string;
  data: Buffer;
  md5: string;
}

export interface Kit {
  files: KitFile[];
  /** Huella del código y las transiciones de plantilla que aplica Actualizar tema. */
  version: string;
}

/**
 * Del comerciante: lo escribe el editor de temas (orden de secciones, grupos de header y pie, sus
 * ajustes). Una actualización nunca los toca; solo se reponen si faltan (principio 4 del spec).
 */
export function isProtected(path: string): boolean {
  return (
    path.startsWith("templates/") ||
    /^sections\/[^/]+\.json$/.test(path) ||
    path === "config/settings_data.json"
  );
}

const md5 = (b: Buffer) => createHash("md5").update(b).digest("hex");

let memo: Kit | null = null;

/** El kit del repo. En producción no cambia mientras corre la instancia: se lee una vez. */
export function readKit(dir = KIT_DIR): Kit {
  if (dir === KIT_DIR && memo && process.env.NODE_ENV === "production")
    return memo;
  const files: KitFile[] = [];
  for (const folder of FOLDERS) {
    const base = join(dir, folder);
    const walk = (d: string) => {
      for (const name of readdirSync(d).sort()) {
        const full = join(d, name);
        if (statSync(full).isDirectory()) walk(full);
        else {
          const data = readFileSync(full);
          files.push({
            path: relative(dir, full).split(sep).join("/"),
            data,
            md5: md5(data),
          });
        }
      }
    };
    walk(base);
  }
  const code = files
    .filter((f) => !isProtected(f.path))
    .map((f) => `${f.path}:${f.md5}`)
    .join("\n");
  // Esta transición también debe ofrecer Actualizar tema cuando el código ya está al día.
  const kit = {
    files,
    version: md5(Buffer.from(`${code}\npdp-intro:1\npdp-review-order:1\npdp-purchase-hierarchy:1\npdp-dispatch-ticket:1\npdp-offer-first:2\npdp-product-template:2`)).slice(0, 10),
  };
  if (dir === KIT_DIR) memo = kit;
  return kit;
}

export interface RemoteFile {
  path: string;
  md5: string | null;
}

export interface UpdatePlan {
  /** Código nuevo o distinto: se sube. */
  upsert: string[];
  /** Del comerciante y ausente en la tienda: se repone (un product.json que falta deja las fichas en 404). */
  restore: string[];
  /** Archivos df-* que ya no existen en el kit: se borran (un componente viejo no queda colgando). */
  remove: string[];
  unchanged: number;
  /** Del comerciante y presente: no se toca. */
  skippedProtected: number;
}

/**
 * `history`: las huellas de las versiones anteriores del kit de cada archivo del comerciante
 * (kit-history.json, generado desde git). Un template igual a una versión nuestra anterior no lo
 * editó nadie: se actualiza. Uno distinto lo cambió el comerciante en el editor: no se toca.
 */
export function planUpdate(
  local: Pick<KitFile, "path" | "md5">[],
  remote: RemoteFile[],
  history: Record<string, string[]> = {},
): UpdatePlan {
  const theirs = new Map(remote.map((r) => [r.path, r.md5]));
  const ours = new Set(local.map((f) => f.path));
  const plan: UpdatePlan = {
    upsert: [],
    restore: [],
    remove: [],
    unchanged: 0,
    skippedProtected: 0,
  };
  for (const f of local) {
    const remoteMd5 = theirs.get(f.path);
    if (isProtected(f.path)) {
      // Lo que falta se repone (Shopify lo descartó o lo borraron).
      if (!theirs.has(f.path)) plan.restore.push(f.path);
      else if (remoteMd5 === f.md5) plan.unchanged++;
      else if (remoteMd5 && history[f.path]?.includes(remoteMd5))
        plan.upsert.push(f.path);
      else plan.skippedProtected++;
      continue;
    }
    if (remoteMd5 === f.md5) plan.unchanged++;
    else plan.upsert.push(f.path);
  }
  for (const r of remote) {
    const name = r.path.split("/").pop() ?? "";
    if (!ours.has(r.path) && name.startsWith("df-") && !isProtected(r.path))
      plan.remove.push(r.path);
  }
  return plan;
}

/** Shopify antepone un comentario (barra-asterisco) a los JSON que guarda el editor: se quita. */
export const parseThemeJson = (text: string) =>
  JSON.parse(text.replace(/^\s*\/\*[\s\S]*?\*\/\s*/, ""));

/**
 * EasySell COD Form (el formulario de pago contra entrega): su app embed queda SIEMPRE encendido en
 * el tema de DropFlex, como en v1. Shopify guarda los app embeds por tema (settings_data ›
 * current.blocks): el kit lo trae encendido, la instalación lo normaliza y cada «Actualizar tema»
 * lo vuelve a encender. El uuid es el de la extensión de la app, el mismo en toda tienda.
 */
export const EASYSELL_EMBED = {
  id: "17754088914158789468",
  type: "shopify://apps/easysell-cod-form/blocks/app-embed/7bfd0a95-6839-4f02-b2ee-896832dbe67e",
} as const;
const isEasySell = (type: unknown) =>
  typeof type === "string" &&
  type.startsWith("shopify://apps/easysell-cod-form/");

/**
 * El settings_data con EasySell encendido: reusa el bloque que ya exista (el primero; los repetidos
 * se quitan) o agrega el del kit. Devuelve null si ya estaba encendido y solo, o si no es JSON.
 */
export function withEasySellOn(settings: string): string | null {
  try {
    const data = parseThemeJson(settings);
    if (!data || typeof data.current !== "object" || data.current === null)
      return null;
    const blocks: Record<string, { type?: string; disabled?: boolean }> = {
      ...(data.current.blocks ?? {}),
    };
    const ids = Object.keys(blocks).filter((id) =>
      isEasySell(blocks[id]?.type),
    );
    if (ids.length === 1 && blocks[ids[0]].disabled !== true) return null;
    if (ids.length) {
      blocks[ids[0]] = { ...blocks[ids[0]], disabled: false };
      for (const id of ids.slice(1)) delete blocks[id];
    } else {
      blocks[EASYSELL_EMBED.id] = {
        type: EASYSELL_EMBED.type,
        disabled: false,
        settings: {},
      } as { type: string; disabled: boolean };
    }
    data.current.blocks = blocks;
    return JSON.stringify(data);
  } catch {
    return null;
  }
}

/**
 * Copia los app embeds (EasySell, Loox, píxeles…) del tema publicado al settings_data del kit: viven
 * por tema, y sin esto quedan apagados en el tema nuevo. Los del kit mandan si ya existen, y
 * EasySell queda encendido (el del tema publicado, si lo tenía). Best effort: si falla, se instala igual.
 */
export function mergeAppEmbeds(
  kitSettings: string,
  liveSettings: string | null,
): string {
  let merged = kitSettings;
  if (liveSettings) {
    try {
      const kit = parseThemeJson(kitSettings);
      const live = parseThemeJson(liveSettings);
      const blocks = (live?.current?.blocks ?? {}) as Record<
        string,
        { type?: string }
      >;
      const embeds = Object.entries(blocks).filter(
        ([, b]) =>
          typeof b?.type === "string" && b.type.startsWith("shopify://apps/"),
      );
      if (embeds.length && typeof kit.current === "object") {
        kit.current.blocks = {
          ...Object.fromEntries(embeds),
          ...(kit.current.blocks ?? {}),
        };
        merged = JSON.stringify(kit);
      }
    } catch {
      merged = kitSettings;
    }
  }
  return withEasySellOn(merged) ?? merged;
}

/** Los archivos del kit que no llegaron al tema (Shopify los descartó al importar). */
export function missingFromTheme(
  kitPaths: string[],
  remote: Set<string>,
): string[] {
  return kitPaths.filter((p) => !remote.has(p));
}

interface ProductBlock {
  type: string;
  disabled?: boolean;
  settings?: Record<string, unknown>;
  blocks?: Record<string, ProductBlock>;
  block_order?: string[];
}

/** Migra una vez la ficha DropFlex anterior; conserva ajustes, bloques ajenos y apagados. */
export function withPdpIntro(
  remote: string,
  kitTemplate: string,
): string | null {
  try {
    const data = parseThemeJson(remote),
      kit = parseThemeJson(kitTemplate);
    if (!data?.sections || !kit?.sections) return null;
    const findDetails = (sections: Record<string, ProductBlock> = {}) => {
      const mains = Object.values(sections).filter(
        (s) => s.type === "product-information",
      );
      if (mains.length !== 1) return undefined;
      const details = Object.values(mains[0].blocks ?? {}).filter(
        (b) => b.type === "_product-details",
      );
      return details.length === 1 ? details[0] : undefined;
    };
    const details = findDetails(data.sections),
      defaults = findDetails(kit.sections);
    if (
      !details?.blocks ||
      !Array.isArray(details.block_order) ||
      !defaults?.blocks ||
      !defaults.blocks.google_rating ||
      !defaults.blocks.gallery_benefits ||
      !defaults.blocks.review_stars ||
      !defaults.blocks.stars_row?.blocks?.event_badges
    )
      return null;
    const blocks = details.blocks;
    const idOf = (type: string) => {
      const ids = Object.keys(blocks).filter((id) => blocks[id].type === type);
      return ids.length === 1 ? ids[0] : undefined;
    };
    // La presencia de los dos bloques nuevos marca la transición. Un orden editado después se conserva.
    if (
      Object.values(blocks).some((b) =>
        ["df-google-rating", "df-gallery-benefits"].includes(b.type),
      )
    )
      return null;
    const title = idOf("df-title"),
      subtitle = idOf("df-subtitle"),
      packs = idOf("df-pack-offers");
    if (!title || !subtitle || !packs || !idOf("buy-buttons")) return null;
    // Solo reconocemos el group del kit anterior, no grupos personalizados con contenido ajeno.
    const groups = Object.entries(blocks).filter(
      ([, b]) =>
        b.type === "group" &&
        Object.values(b.blocks ?? {}).some(
          (child) => child.type === "df-review-stars",
        ) &&
        Object.values(b.blocks ?? {}).every((child) =>
          [
            "df-review-stars",
            "df-hype-badge",
            "df-social-badge",
            "df-event-badges",
          ].includes(child.type),
        ),
    );
    if (
      groups.length !== 1 ||
      Object.values(blocks).some((b) => b.type === "df-review-stars")
    )
      return null;
    const [badgesId, badges] = groups[0];
    if (
      [title, subtitle, packs, badgesId].some(
        (id) => !details.block_order!.includes(id),
      )
    )
      return null;
    const reviewIds = Object.keys(badges.blocks!).filter(
      (id) => badges.blocks![id].type === "df-review-stars",
    );
    if (reviewIds.length !== 1 || !badges.block_order?.includes(reviewIds[0]))
      return null;
    const freshId = (base: string, siblings: Record<string, ProductBlock>) => {
      let id = base;
      while (Object.hasOwn(siblings, id)) id += "_df";
      return id;
    };
    const reviewId = freshId(reviewIds[0], blocks);
    const review = badges.blocks![reviewIds[0]];
    blocks[reviewId] = {
      ...review,
      ...(badges.disabled === true || defaults.blocks.review_stars.disabled === true ? { disabled: true } : {}),
      settings: {
        ...review.settings,
        ...defaults.blocks.review_stars.settings,
      },
    };
    delete badges.blocks![reviewIds[0]];
    badges.block_order = (badges.block_order ?? []).filter(
      (id) => id !== reviewIds[0],
    );
    const socialId = idOf("df-social-badge");
    if (
      socialId &&
      details.block_order.includes(socialId) &&
      !Object.values(badges.blocks!).some((b) => b.type === "df-social-badge")
    ) {
      const nestedId = freshId(socialId, badges.blocks!);
      badges.blocks![nestedId] = blocks[socialId];
      badges.block_order.push(nestedId);
      delete blocks[socialId];
    }
    if (
      !Object.values(badges.blocks!).some((b) => b.type === "df-event-badges")
    ) {
      const eventId = freshId("event_badges", badges.blocks!);
      badges.blocks![eventId] = structuredClone(
        defaults.blocks.stars_row.blocks!.event_badges,
      );
      badges.block_order.unshift(eventId);
    }
    badges.settings = {
      ...badges.settings,
      gap: defaults.blocks.stars_row.settings!.gap,
      vertical_on_mobile:
        defaults.blocks.stars_row.settings!.vertical_on_mobile,
    };
    const googleId = freshId("google_rating", blocks),
      benefitsId = freshId("gallery_benefits", blocks);
    blocks[googleId] = structuredClone(defaults.blocks.google_rating);
    blocks[benefitsId] = structuredClone(defaults.blocks.gallery_benefits);
    const intro = [
      googleId,
      reviewId,
      badgesId,
      title,
      subtitle,
      benefitsId,
      packs,
    ];
    const candidateProof = idOf("df-social-proof");
    const proofId =
      candidateProof && details.block_order.includes(candidateProof)
        ? candidateProof
        : undefined;
    const remaining = details.block_order.filter(
      (id) => blocks[id] && !intro.includes(id) && id !== proofId,
    );
    if (proofId) {
      const ugc = idOf("df-ugc-slider");
      const index = ugc ? remaining.indexOf(ugc) : -1;
      remaining.splice(index >= 0 ? index + 1 : remaining.length, 0, proofId);
    }
    details.block_order = [...intro, ...remaining];
    return JSON.stringify(data);
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

/** Acerca título y precio en la ficha reconocible del kit; nunca recupera bloques ni cambia ajustes. */
export function withPdpPurchaseHierarchy(remote: string): string | null {
  let data;
  try { data = parseThemeJson(remote); }
  catch (error) { if (error instanceof SyntaxError) return null; throw error; }
  if (!data?.sections) return null;
  let changed = false;
  const previous = ["df-google-rating", "df-review-stars", "group", "df-title", "df-subtitle", "df-gallery-benefits", "df-pack-offers", "_divider", "df-price", "df-benefit-usps", "buy-buttons", "payment-icons"];
  const next = ["df-google-rating", "df-review-stars", "df-title", "df-price", "df-subtitle", "df-pack-offers", "df-benefit-usps", "buy-buttons", "df-inventory", "payment-icons", "_divider", "df-gallery-benefits", "group"];
  for (const main of Object.values(data.sections) as ProductBlock[]) {
    if (main.type !== "product-information") continue;
    for (const details of Object.values(main.blocks ?? {})) {
      if (details.type !== "_product-details" || !details.blocks || !Array.isArray(details.block_order)) continue;
      const blocks = details.blocks;
      const ids = new Map<string, string>();
      for (const type of next) {
        const matches = details.block_order.filter(id => blocks[id]?.type === type);
        if (matches.length === 1) ids.set(type, matches[0]);
      }
      if (next.some(type => !ids.has(type))) continue;
      const badges = blocks[ids.get("group")!];
      if (!badges.blocks || Object.values(badges.blocks).some(b => !["df-event-badges", "df-hype-badge", "df-social-badge"].includes(b.type))) continue;
      // Solo el orden anterior conocido. Personalizaciones posteriores y bloques eliminados se conservan.
      const old = details.block_order.filter(id => previous.includes(blocks[id]?.type)).map(id => blocks[id].type);
      if (JSON.stringify(old) !== JSON.stringify(previous)) continue;
      const moving = new Set(ids.values());
      const ordered = next.map(type => ids.get(type)!);
      let position = 0;
      details.block_order = details.block_order.map(id => moving.has(id) ? ordered[position++] : id);
      changed = true;
    }
  }
  return changed ? JSON.stringify(data) : null;
}

/** Sitúa el ticket y el reaseguro COD antes del botón, solo desde el orden conocido del kit. */
export function withPdpDispatchTicket(remote: string): string | null {
  let data;
  try { data = parseThemeJson(remote); }
  catch (error) { if (error instanceof SyntaxError) return null; throw error; }
  if (!data?.sections) return null;
  let changed = false;
  const previous = ["df-title", "df-price", "df-subtitle", "df-pack-offers", "df-benefit-usps", "buy-buttons", "df-inventory", "payment-icons", "_divider", "df-gallery-benefits", "group", "df-shipping-timeline", "df-benefit-double-box"];
  for (const main of Object.values(data.sections) as ProductBlock[]) {
    if (main.type !== "product-information") continue;
    for (const details of Object.values(main.blocks ?? {})) {
      if (details.type !== "_product-details" || !details.blocks || !Array.isArray(details.block_order)) continue;
      const blocks = details.blocks, order = details.block_order;
      const own = order.filter(id => previous.includes(blocks[id]?.type));
      if (JSON.stringify(own.map(id => blocks[id].type)) !== JSON.stringify(previous)) continue;
      const shipping = own.find(id => blocks[id].type === "df-shipping-timeline")!;
      const cod = own.find(id => blocks[id].type === "df-benefit-double-box")!;
      const next = order.filter(id => id !== shipping && id !== cod);
      next.splice(next.findIndex(id => blocks[id].type === "buy-buttons"), 0, shipping, cod);
      details.block_order = next;
      changed = true;
    }
  }
  return changed ? JSON.stringify(data) : null;
}

/** Oferta y CTA antes del ticket, solo desde la composición anterior reconocible del kit. */
export function withPdpOfferFirst(remote: string, repairInitialRelease = false): string | null {
  let data;
  try { data = parseThemeJson(remote); }
  catch (error) { if (error instanceof SyntaxError) return null; throw error; }
  if (!data?.sections) return null;
  let changed = false;
  const previous = ["df-title", "df-price", "df-subtitle", "df-pack-offers", "df-benefit-usps", "df-shipping-timeline", "df-benefit-double-box", "buy-buttons", "df-inventory", "payment-icons", "_divider", "df-gallery-benefits", "group"];
  const next = ["df-title", "df-price", "df-subtitle", "df-pack-offers", "df-benefit-usps", "buy-buttons", "df-shipping-timeline", "df-benefit-double-box", "df-inventory", "payment-icons", "_divider", "df-gallery-benefits", "group"];
  for (const main of Object.values(data.sections) as ProductBlock[]) {
    if (main.type !== "product-information") continue;
    for (const details of Object.values(main.blocks ?? {})) {
      if (details.type !== "_product-details" || !details.blocks || !Array.isArray(details.block_order)) continue;
      const blocks = details.blocks;
      const own = details.block_order.filter(id => previous.includes(blocks[id]?.type));
      const types = own.map(id => blocks[id].type);
      const price = own.find(id => blocks[id].type === "df-price");
      // La primera distribución ya movió el botón pero Shopify materializó el default antiguo.
      // Solo esa versión instalada puede reparar una ficha ya migrada; los ajustes futuros se respetan.
      if (repairInitialRelease && price && blocks[price].settings?.price_size === 28 &&
          details.block_order.some(id => blocks[id]?.type === "df-purchase-confidence") &&
          JSON.stringify(types) === JSON.stringify(next.filter(type => types.includes(type)))) {
        blocks[price].settings!.price_size = 48;
        changed = true;
        continue;
      }
      // Omisiones expresas siguen omitidas; duplicados y composiciones personalizadas no se migran.
      if (["df-title", "df-price", "buy-buttons", "df-shipping-timeline"].some(type => !types.includes(type))) continue;
      if (new Set(types).size !== types.length) continue;
      if (JSON.stringify(types) !== JSON.stringify(previous.filter(type => types.includes(type)))) continue;
      const group = own.find(id => blocks[id].type === "group");
      if (group && (!blocks[group].blocks || Object.values(blocks[group].blocks!).some(b => !["df-event-badges", "df-hype-badge", "df-social-badge"].includes(b.type)))) continue;
      // 28 era el default de la ficha anterior, persistido por Shopify al abrir el editor.
      // Otros tamaños explícitos conservan su valor; una ficha ya migrada no vuelve a cambiarlo.
      if (price && blocks[price].settings?.price_size === 28) blocks[price].settings!.price_size = 48;
      const ids = new Map(own.map(id => [blocks[id].type, id]));
      const ordered = next.flatMap(type => ids.has(type) ? [ids.get(type)!] : []);
      const moving = new Set(own);
      let position = 0;
      details.block_order = details.block_order.map(id => moving.has(id) ? ordered[position++] : id);
      // Reutiliza una nota ya existente, incluso apagada. Nunca reemplaza otro bloque con el mismo id.
      let confidence = Object.keys(blocks).find(id => blocks[id].type === "df-purchase-confidence");
      const confidenceOmitted = confidence && !details.block_order.includes(confidence);
      if (!confidence) {
        confidence = "purchase_confidence";
        while (blocks[confidence]) confidence += "_";
        blocks[confidence] = { type: "df-purchase-confidence", settings: {} };
      }
      if (!confidenceOmitted) {
        details.block_order = details.block_order.filter(id => id !== confidence);
        details.block_order.splice(details.block_order.indexOf(ids.get("buy-buttons")!) + 1, 0, confidence);
      }
      changed = true;
    }
  }
  return changed ? JSON.stringify(data) : null;
}

/** Invierte el grupo anterior de reseñas del kit sin tocar ajustes ni órdenes personalizados. */
export function withPdpReviewOrder(remote: string): string | null {
  let data;
  try { data = parseThemeJson(remote); }
  catch (error) { if (error instanceof SyntaxError) return null; throw error; }
  if (!data?.sections) return null;
  let changed = false;
  for (const main of Object.values(data.sections) as ProductBlock[]) {
    if (main.type !== "product-information") continue;
    for (const details of Object.values(main.blocks ?? {})) {
      if (details.type !== "_product-details" || !details.blocks || !Array.isArray(details.block_order)) continue;
      const order = details.block_order;
      if (["df-review-slider", "df-social-proof"].some(type => order.filter(id => details.blocks![id]?.type === type).length !== 1)) continue;
      const index = order.findIndex(id => details.blocks![id]?.type === "df-review-slider");
      if (index < 0) continue;
      const proofIndex = details.blocks[order[index + 1]]?.type === "df-social-proof" ? index + 1
        : details.blocks[order[index + 1]]?.type === "df-ugc-slider" && details.blocks[order[index + 2]]?.type === "df-social-proof" ? index + 2 : -1;
      if (proofIndex < 0) continue;
      const [proof] = order.splice(proofIndex, 1);
      order.splice(index, 0, proof);
      changed = true;
    }
  }
  return changed ? JSON.stringify(data) : null;
}

/** Agrega las nuevas secciones a plantillas DropFlex personalizadas sin cambiar sus ajustes. */
export function withPdpSections(
  remote: string,
  kitTemplate: string,
): string | null {
  try {
    const data = parseThemeJson(remote),
      kit = parseThemeJson(kitTemplate);
    if (!data?.sections || !Array.isArray(data.order) || !kit?.sections)
      return null;
    if (
      !Object.values(data.sections).some(
        (s) => (s as { type?: string }).type === "product-information",
      )
    )
      return null;
    const newTypes = new Set([
      "df-community-photos",
      "df-offer-ticker",
      "df-product-includes",
      "df-usage-steps",
      "df-use-cases",
      "df-before-after",
      "df-results-timeline",
      "df-customer-stories",
      "df-expert-endorsement",
      "df-mechanism",
      "df-guarantee",
      "df-offer-summary",
    ]);
    const present = new Set(
      Object.values(data.sections).map((s) => (s as { type?: string }).type),
    );
    let changed = false;
    for (const key of kit.order) {
      const section = kit.sections[key];
      if (!newTypes.has(section.type) || present.has(section.type)) continue;
      let id = key;
      while (Object.hasOwn(data.sections, id)) id += "_df";
      const previous = kit.order
        .slice(0, kit.order.indexOf(key))
        .reverse()
        .find((k: string) =>
          data.order.some(
            (id: string) => data.sections[id]?.type === kit.sections[k].type,
          ),
        );
      const anchor = previous
        ? data.order.findIndex(
            (id: string) =>
              data.sections[id]?.type === kit.sections[previous].type,
          )
        : data.order.length - 1;
      data.sections[id] = section;
      data.order.splice(anchor + 1, 0, id);
      present.add(section.type);
      changed = true;
    }
    if (Object.keys(data.sections).length > 25)
      throw new Error(
        "La plantilla supera las 25 secciones de Shopify. Quita secciones duplicadas antes de actualizar la PDP.",
      );
    return changed ? JSON.stringify(data) : null;
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

const priorPdpSections = [
  "main", "scrolling_benefits", "pain_block", "image_with_benefits", "mechanism",
  "use_cases", "before_after", "stats_with_image", "results_timeline", "usage_steps",
  "product_includes", "insta_story", "customer_stories", "review_wall", "expert_endorsement",
  "comparison_table", "guarantee", "faq_and_text", "offer_summary",
];
const priorShrinePdpSections = [
  "main", "ugc_slider", "pain_block", "mechanism", "before_after", "image_with_benefits",
  "use_cases", "stats_with_image", "results_timeline", "usage_steps", "product_includes",
  "insta_story", "customer_stories", "expert_endorsement", "offer_summary", "comparison_table",
  "faq_and_text", "community_photos", "offer_ticker", "scrolling_benefits", "guarantee", "review_wall",
];
const priorPdpBlocks = [
  "google_rating", "review_stars", "title", "price", "subtitle", "pack_offers", "benefit_usps",
  "buy_buttons", "purchase_confidence", "shipping_timeline", "benefit_double_box", "inventory",
  "payment_icons", "divider", "gallery_benefits", "stars_row", "gif_strip", "social_proof",
  "review_slider", "ugc_slider", "details_accordion",
];

/** Las composiciones personalizadas mantienen su estructura y sus bloques Liquid compatibles. */
export function withPdpProductTemplate(remote: string, kitTemplate: string): string | null {
  let data, kit;
  try {
    data = parseThemeJson(remote);
    kit = parseThemeJson(kitTemplate);
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
  const matches = (current: string[] | undefined, previous: string[]) =>
    JSON.stringify(current) === JSON.stringify(previous);
  if (matches(data?.order, priorShrinePdpSections)) {
    if (!Array.isArray(kit?.order) || matches(data.order, kit.order) ||
      kit.order.length !== priorShrinePdpSections.length ||
      !kit.order.every((key: string) => data.sections?.[key]?.type === kit.sections?.[key]?.type && data.sections?.[key]?.type)) return null;
    data.order = [...kit.order];
    return JSON.stringify(data);
  }
  const details = data?.sections?.main?.blocks?.["product-details"];
  const defaults = kit?.sections?.main?.blocks?.["product-details"];
  if (
    !matches(data?.order, priorPdpSections) ||
    !matches(details?.block_order, priorPdpBlocks) ||
    !defaults?.block_order || !kit.sections?.ugc_slider ||
    data.sections.main.type !== "product-information" ||
    details.type !== "_product-details" ||
    details.blocks?.ugc_slider?.type !== "df-ugc-slider"
  ) return null;

  for (const id of ["community_photos", "offer_ticker", "ugc_slider"]) {
    if (Object.hasOwn(data.sections, id)) return null;
  }

  const video = details.blocks.ugc_slider;
  data.sections.ugc_slider = video.disabled
    ? { ...kit.sections.ugc_slider, disabled: true }
    : structuredClone(kit.sections.ugc_slider);
  data.sections.ugc_slider.blocks["video-proof"] = { ...video, static: true };
  delete data.sections.ugc_slider.blocks["video-proof"].disabled;
  delete details.blocks.ugc_slider;
  details.block_order = [...defaults.block_order];
  data.sections.community_photos = kit.sections.community_photos;
  data.sections.offer_ticker = kit.sections.offer_ticker;
  data.order = [...kit.order];
  return JSON.stringify(data);
}
