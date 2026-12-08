import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { Severity, themeCheckRun } from "@shopify/theme-check-node";
import { walk } from "@shopify/liquid-html-parser";
import { strFromU8 } from "fflate";
import { liquidSection, parseThemeJson, readThemeArchive } from "../lib/shopify/shrine/source.mjs";
import { themeSettingsPath } from "../lib/shopify/shrine/theme.mjs";

async function checkTheme(root, files) {
  const paths = Object.keys(files);
  await Promise.all([...new Set(paths.map(dirname))].map((dir) => mkdir(join(root, dir), { recursive: true })));
  await Promise.all(paths.map((name) => writeFile(join(root, name), files[name])));
  const { offenses, theme } = await themeCheckRun(root);
  return { theme, errors: offenses.filter(({ severity }) => severity === Severity.ERROR).map((error) => {
    const filename = relative(root, fileURLToPath(error.uri));
    const source = files[filename];
    const excerpt = source ? strFromU8(source).slice(error.start.index, error.end.index) : "";
    return {
      key: JSON.stringify([filename, error.check, error.message, excerpt]),
      message: `${filename}:${error.start.line + 1} ${error.check}: ${error.message}`,
    };
  }) };
}

function settingIssues(settings, definitions = [], prefix) {
  const byId = new Map(definitions.map((definition) => [definition.id, definition]));
  return Object.entries(settings ?? {}).flatMap(([id, value]) => {
    const definition = byId.get(id);
    const label = `${prefix}.${id}`;
    if (!definition) return [`${label} no figura en el schema.`];
    if (typeof value === "string" && value.startsWith("{{") && value.endsWith("}}")) return [];
    if (definition.type === "range") {
      const { min, max, step = 1 } = definition;
      const steps = (value - min) / step;
      if (typeof value !== "number" || value < min || value > max || Math.abs(steps - Math.round(steps)) > 1e-9) {
        return [`${label} debe ser un número entre ${min} y ${max}, con paso ${step}.`];
      }
    }
    if (["select", "radio", "text_alignment"].includes(definition.type) && (typeof value !== "string" ||
      (definition.options?.length && !definition.options.some((option) => option.value === value)))) {
      return [`${label} debe ser una opción de texto del schema.`];
    }
    if (definition.type === "checkbox" && typeof value !== "boolean") return [`${label} debe ser true o false.`];
    if (definition.type === "number" && value !== null && typeof value !== "number") return [`${label} debe ser un número.`];
    return [];
  });
}

function orderIssues(order, entries, label) {
  return (order ?? []).filter((id) => !Object.hasOwn(entries ?? {}, id)).map((id) => `${label} referencia «${id}», que no existe.`);
}

function blockIssues(node, schema, prefix, read) {
  const issues = settingIssues(node.settings, schema.settings, prefix);
  for (const [id, block] of Object.entries(node.blocks ?? {})) {
    if (block.type.startsWith("shopify://")) continue;
    const inline = schema.blocks?.find(({ type }) => type === block.type);
    const blockPath = `blocks/${block.type}.liquid`;
    const allowThemeBlock = (block.static || !block.type.startsWith("_") && schema.blocks?.some(({ type }) => type === "@theme"));
    const external = (inline || allowThemeBlock) && read(blockPath);
    const definition = external ? liquidSection(external, blockPath).schema : inline;
    if (!definition) issues.push(`${prefix}.${id} usa un tipo de bloque no admitido («${block.type}»).`);
    else issues.push(...blockIssues(block, definition, `${prefix}.${id}`, read));
  }
  return issues.concat(orderIssues(node.block_order, node.blocks, `${prefix}.block_order`));
}

export function templateIssues(name, json, read) {
  const issues = orderIssues(json.order, json.sections, `${name}.order`);
  for (const [id, section] of Object.entries(json.sections ?? {})) {
    if (section.type.startsWith("shopify://")) continue;
    const path = `sections/${section.type}.liquid`;
    const liquid = read(path);
    if (!liquid) issues.push(`${name}.${id} referencia ${path}, que no existe.`);
    else issues.push(...blockIssues(section, liquidSection(liquid, path).schema, `${name}.${id}`, read));
  }
  return issues;
}

function importIssues(source, built, touched, theme) {
  const issues = [];
  const read = (name) => built.files[name] && built.read(name);
  for (const name of touched.filter((name) => /^(templates\/.*|sections\/[^/]+-group)\.json$/.test(name))) {
    issues.push(...templateIssues(name, parseThemeJson(built.read(name)), read));
  }
  if (touched.includes(themeSettingsPath)) {
    const previous = parseThemeJson(source.read(themeSettingsPath)).current;
    const current = parseThemeJson(built.read(themeSettingsPath)).current;
    if (current && typeof current === "object") {
      const changed = Object.fromEntries(Object.entries(current).filter(([id, value]) =>
        !["blocks", "sections", "content_for_index"].includes(id) && JSON.stringify(value) !== JSON.stringify(previous?.[id])));
      const definitions = parseThemeJson(built.read("config/settings_schema.json")).flatMap((group) => group.settings ?? []);
      issues.push(...settingIssues(changed, definitions, themeSettingsPath));
    }
  }
  for (const { uri, ast } of theme) {
    const name = touched.find((file) => file.endsWith(".liquid") && uri.endsWith(`/${file}`));
    if (!name || ast.type !== "Document") continue;
    const topLevel = new Set(ast.children);
    walk(ast, (node) => {
      if (node.type === "LiquidRawTag" && ["stylesheet", "javascript", "schema"].includes(node.name) && !topLevel.has(node)) {
        const line = built.read(name).slice(0, node.position.start).split("\n").length;
        issues.push(`${name}:${line} {% ${node.name} %} debe estar en el nivel superior.`);
      }
    });
  }
  return issues;
}

export async function checkShrineArchive(source, bytes, touched) {
  const built = readThemeArchive(bytes);
  const temp = await mkdtemp(join(tmpdir(), "dropflex-theme-check-"));
  try {
    const runs = await Promise.allSettled([
      checkTheme(join(temp, "source"), source.files),
      checkTheme(join(temp, "release"), built.files),
    ]);
    for (const run of runs) if (run.status === "rejected") throw run.reason;
    const [original, candidate] = runs.map(({ value }) => value);
    const inherited = new Map();
    for (const { key } of original.errors) inherited.set(key, (inherited.get(key) ?? 0) + 1);
    const errors = importIssues(source, built, touched, candidate.theme);
    for (const { key, message } of candidate.errors) {
      const count = inherited.get(key) ?? 0;
      if (count) inherited.set(key, count - 1);
      else errors.push(message);
    }
    if (errors.length) throw new Error(`Falló la validación del template de Shopify:\n${errors.join("\n")}`);
    console.log(`Theme Check · ${candidate.theme.length} archivos · 0 errores nuevos · ${candidate.errors.length} diagnósticos heredados de ShrineEnry`);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
