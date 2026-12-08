import { createHash } from "node:crypto";
import { parseThemeJson } from "./source.mjs";

function sortKeys(value) {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sortKeys(value[key])]));
}

function comparable(filename, text) {
  if (!filename.endsWith(".json")) return text.replace(/\r\n/g, "\n");
  return JSON.stringify(sortKeys(parseThemeJson(text)));
}

export function templateRevision(files) {
  const entries = Object.keys(files).sort().map((filename) => [filename, comparable(filename, files[filename])]);
  return createHash("sha256").update(JSON.stringify(entries)).digest("hex");
}

export function themeFileMatches(filename, expected, remote) {
  if (!remote) return false;
  if (createHash("md5").update(expected).digest("hex") === remote.checksumMd5) return true;
  if (typeof remote.content !== "string") return false;
  try {
    return comparable(filename, expected) === comparable(filename, remote.content);
  } catch {
    return false;
  }
}
