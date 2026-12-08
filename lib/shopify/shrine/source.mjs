import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { tmpdir } from "node:os";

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
  const archive = resolve(path);
  const cache = new Map();
  const read = (file) => {
    if (!cache.has(file)) {
      try {
        cache.set(file, execFileSync("unzip", ["-p", archive, file], {
          encoding: "utf8", maxBuffer: 8 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"],
        }));
      } catch {
        throw new Error("El ZIP de ShrineEnry no contiene " + file + ".");
      }
    }
    return cache.get(file);
  };
  return { archive, ...themeFromFiles(read) };
}

export async function writeThemeArchive(theme, generated, output) {
  if (!isAbsolute(output)) throw new Error("La ruta del ZIP de salida debe ser absoluta.");
  const dir = await mkdtemp(join(tmpdir(), "dropflex-shrine-"));
  try {
    const archive = join(dir, "theme.zip");
    await cp(theme.archive, archive);
    for (const [file, value] of Object.entries(generated)) {
      const target = join(dir, file);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, value);
    }
    execFileSync("zip", ["-q", archive, ...Object.keys(generated)], { cwd: dir, stdio: ["ignore", "pipe", "pipe"] });
    await mkdir(dirname(output), { recursive: true });
    await cp(archive, output, { force: true });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
