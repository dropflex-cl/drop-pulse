import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { adaptTheme, themeSettingsPath } from "./theme.mjs";
import { withEasySellEmbed } from "./easysell.mjs";

export const shrineSourceBucket = "theme-artifacts";
export const shrineSourceObject = "shrine/ShrineEnry-PRO.zip";
export const shrineSourcePath = "../documentation/ShrineEnry/ShrineEnry-PRO.zip";
export const shrineReleaseName = "ShrineEnry-DropFlex.zip";
export const shrineReleasePath = `.shopify-build/${shrineReleaseName}`;

export async function buildShrineFiles(theme, options = {}) {
  const files = adaptTheme(theme, options);
  for (const name of ["description", "support", "landing-header", "landing-footer", "purchase"]) {
    files[`snippets/df-shrine-${name}.liquid`] = await readFile(
      join(process.cwd(), "lib", "shopify", "shrine", "liquid", `${name}.liquid`), "utf8",
    );
  }
  for (const [asset, source] of [
    ["df-shrine-purchase.js", "df-shrine-purchase.mjs"],
    ["df-shrine-landing.css", "df-shrine-landing.css"],
  ]) {
    files[`assets/${asset}`] = await readFile(join(process.cwd(), "lib", "shopify", "shrine", "assets", source), "utf8");
  }
  const settings = withEasySellEmbed(options.settingsData === undefined ? theme.read(themeSettingsPath) : options.settingsData);
  if (settings) files[themeSettingsPath] = settings;
  return files;
}
