import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { strFromU8, unzipSync } from "fflate";
import {
  adaptLayout, adaptTheme, repairShrineLiquid, themeLayoutPath, themeSchemaPath,
  themeSettingsPath, themeTemplatePath, withChristmasSetting,
} from "./theme.mjs";
import { withEasySellEmbed } from "./easysell.mjs";
import { themeFromFiles } from "./source.mjs";

export const shrineSourceBucket = "theme-artifacts";
export const shrineSourceObject = "shrine/ShrineEnry-PRO.zip";
export const shrineSourcePath = "../documentation/ShrineEnry/ShrineEnry-PRO.zip";
export const shrineReleaseName = "ShrineEnry-DropFlex.zip";
export const shrineReleasePath = `.shopify-build/${shrineReleaseName}`;

export async function buildShrineFiles(theme) {
  const repairs = repairShrineLiquid(theme.read);
  const source = themeFromFiles((name) => repairs[name] ?? theme.read(name));
  const files = { ...repairs, ...adaptTheme(source) };
  for (const name of ["benefits", "christmas", "description", "support", "landing-header", "datazo-logo", "landing-footer", "purchase", "testimonials-video"]) {
    files[`snippets/df-shrine-${name}.liquid`] = await readFile(
      join(process.cwd(), "lib", "shopify", "shrine", "liquid", `${name}.liquid`), "utf8",
    );
  }
  for (const [asset, source] of [
    ["df-shrine-purchase.js", "df-shrine-purchase.mjs"],
    ["df-shrine-countdown.js", "df-shrine-countdown.mjs"],
    ["df-shrine-ugc.js", "df-shrine-ugc.mjs"],
    ["df-shrine-christmas.css", "df-shrine-christmas.css"],
    ["df-shrine-landing.css", "df-shrine-landing.css"],
  ]) {
    files[`assets/${asset}`] = await readFile(join(process.cwd(), "lib", "shopify", "shrine", "assets", source), "utf8");
  }
  const settings = withEasySellEmbed(theme.read(themeSettingsPath));
  if (settings) files[themeSettingsPath] = settings;
  return files;
}

export function isShrineUpdateFile(name) {
  return name === themeLayoutPath || name === themeTemplatePath || /^(assets|sections|snippets)\/df-shrine-[^/]+$/.test(name);
}

export function readShrineUpdateFiles(bytes) {
  const files = unzipSync(bytes, {
    filter: ({ name }) => isShrineUpdateFile(name),
  });
  if (!files[themeLayoutPath]?.length || !files[themeTemplatePath]?.length) {
    throw new Error("El ZIP de ShrineEnry no contiene el template de DropFlex.");
  }
  return Object.fromEntries(Object.entries(files).map(([name, contents]) => [name, strFromU8(contents)]));
}

export function prepareShrineUpdate(releaseFiles, layout, settingsData, settingsSchema) {
  const files = { ...releaseFiles };
  // Merge into the installed schema, never replace a merchant's settings with the ZIP defaults.
  if (settingsSchema) files[themeSchemaPath] = withChristmasSetting(settingsSchema);
  else delete files[themeSchemaPath];
  if (layout) {
    try {
      files[themeLayoutPath] = adaptLayout(layout);
    } catch {
      // Reapply the release layout when the installed hooks cannot be updated in place.
    }
  }
  try {
    const settings = withEasySellEmbed(settingsData);
    if (settings && settings !== settingsData) files[themeSettingsPath] = settings;
  } catch (error) {
    // Recover the template without replacing settings we cannot parse with archive defaults.
    if (!(error instanceof SyntaxError)) throw error;
  }
  return files;
}
