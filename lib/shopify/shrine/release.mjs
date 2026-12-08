import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { adaptTheme } from "./theme.mjs";

export const shrineSourceBucket = "theme-artifacts";
export const shrineSourceObject = "shrine/ShrineEnry-PRO.zip";
export const shrineSourcePath = "../documentation/ShrineEnry/ShrineEnry-PRO.zip";
export const shrineReleaseName = "ShrineEnry-DropFlex.zip";
export const shrineReleasePath = `.shopify-build/${shrineReleaseName}`;

export async function buildShrineFiles(theme, options) {
  const files = adaptTheme(theme, options);
  for (const name of ["description", "support"]) {
    files[`snippets/df-shrine-${name}.liquid`] = await readFile(
      join(process.cwd(), "lib", "shopify", "shrine", "liquid", `${name}.liquid`), "utf8",
    );
  }
  return files;
}
