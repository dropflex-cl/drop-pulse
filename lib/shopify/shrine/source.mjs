import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

export const filesForType = Object.freeze({
  announcement_bar: "enri-barra-urgencia",
  comparison: "comparativa-animada",
  journey: "ruta-estado-ab",
  faq: "enri-faq-interactivo",
  community: "enri-comunidad-ugc",
  offer_ticker: "enri-ticker-cintas",
  guarantee: "enri-garantia",
  testimonials_video: "enri-videos-testimonios",
  animated_separator: "enri-separador-animado",
  written_reviews: "multicolumn",
  static_divider: "section-divider",
});

export function parseThemeJson(text) {
  // Multicolumn in the supplied ZIP has trailing commas outside string literals.
  return JSON.parse(text.replace(/^\s*\/\*[\s\S]*?\*\//, "")
    .replace(/"(?:[^"\\]|\\.)*"|,(?=\s*[}\]])/g, (match) => match === "," ? "" : match));
}

export function liquidSection(text, name) {
  const parts = /^(.*?)(\{%-?\s*schema\s*-?%\})([\s\S]*?)(\{%-?\s*endschema\s*-?%\})\s*$/s.exec(text);
  if (!parts) throw new Error("Falta el schema Liquid de " + name + ".");
  return { markup: parts[1], schema: parseThemeJson(parts[3]) };
}

const sectionNames = new Set([...Object.values(filesForType), "main-product", "header", "footer", "related-products"]);

export const themeBaseFiles = [
  ...Array.from(sectionNames, (name) => `sections/${name}.liquid`),
  "templates/product.json", "sections/header-group.json", "sections/footer-group.json",
  "snippets/enri-pagos-urgencia.liquid", "layout/theme.liquid",
];

export function themeFromFiles(read) {
  const sections = Object.fromEntries(Array.from(sectionNames, (name) =>
    [name, liquidSection(read(`sections/${name}.liquid`), name)]));
  return {
    read,
    sections,
    product: parseThemeJson(read("templates/product.json")),
    header: parseThemeJson(read("sections/header-group.json")),
    footer: parseThemeJson(read("sections/footer-group.json")),
  };
}

export function readTheme(path) {
  return readThemeArchive(readFileSync(path));
}

export function readThemeArchive(archive) {
  let unpacked = 0;
  const files = unzipSync(archive, {
    filter: ({ name, originalSize }) => {
      if (name.endsWith("/")) return false;
      if (!/^(assets|blocks|config|layout|locales|sections|snippets|templates)\//.test(name) ||
        name.includes("\\") || name.split("/").some((part) => !part || part === "." || part === "..")) {
        throw new Error("El ZIP de ShrineEnry contiene una ruta no válida.");
      }
      unpacked += originalSize;
      if (unpacked > 64_000_000) throw new Error("El ZIP de ShrineEnry supera el límite de archivos descomprimidos.");
      return true;
    },
  });
  const cache = new Map();
  const read = (file) => {
    if (!cache.has(file)) {
      if (!Object.hasOwn(files, file)) throw new Error("El ZIP de ShrineEnry no contiene " + file + ".");
      cache.set(file, strFromU8(files[file]));
    }
    return cache.get(file);
  };
  return { files, ...themeFromFiles(read) };
}

export async function writeThemeArchive(theme, generated, output) {
  const files = { ...theme.files };
  for (const [file, value] of Object.entries(generated)) files[file] = strToU8(value);
  // Stable file order and timestamps keep identical releases byte-for-byte identical.
  const ordered = Object.fromEntries(Object.keys(files).sort().map((name) => [name, files[name]]));
  const archive = zipSync(ordered, { mtime: new Date(1980, 0, 1) });
  await mkdir(dirname(output), { recursive: true, mode: 0o700 });
  const temporary = `${output}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, archive, { mode: 0o600 });
    await rename(temporary, output);
  } finally {
    await rm(temporary, { force: true });
  }
  return archive;
}
