import { createHash } from "node:crypto";
import sanitizeHtml from "sanitize-html";

export const namespace = "dropflex";
export const keys = Object.freeze({ document: "shrine_pdp", files: "shrine_files", gallery: "shrine_gallery" });

export function token(...segments) {
  return "df" + createHash("sha256").update(JSON.stringify(segments)).digest("hex").slice(0, 18);
}

export const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;",
})[char]);

export function safeUrl(value) {
  if (typeof value !== "string" || /[\s<>"'\\]/.test(value)) return "";
  if (/^(?:\/(?!\/)|#|\?)/.test(value)) return value;
  try {
    const url = new URL(value);
    if (["https:", "http:", "mailto:", "tel:"].includes(url.protocol) && !url.username && !url.password) return value;
  } catch {
    // An empty URL leaves the original theme fallback in control.
  }
  return "";
}

export function cleanHtml(value) {
  return sanitizeHtml(String(value ?? ""), {
    allowedTags: ["b", "strong", "em", "i", "u", "p", "span", "br", "ul", "ol", "li", "a",
      "blockquote", "h2", "h3", "h4", "table", "thead", "tbody", "tr", "th", "td"],
    allowedAttributes: { a: ["href", "title"] },
    allowedSchemes: ["https", "http", "mailto", "tel"],
    allowProtocolRelative: false,
  });
}

export function textOf(copy) {
  if (typeof copy === "string") return copy;
  if (!copy) return "";
  return copy.text ?? copy.segments?.map((segment) => segment.text).join("") ??
    sanitizeHtml(copy.html ?? "", { allowedTags: [], allowedAttributes: {} });
}

export function htmlOf(copy) {
  return copy?.html != null ? cleanHtml(copy.html) : escapeHtml(textOf(copy));
}

export function highlighted(copy) {
  if (!copy) return "";
  if (copy.segments?.length) return copy.segments.map((s) => s.highlighted ? "[" + s.text + "]" : s.text).join("");
  const text = textOf(copy);
  return copy.highlight && text.includes(copy.highlight) ? text.replace(copy.highlight, "[" + copy.highlight + "]") : text;
}

export function defaultSettings(fields) {
  return Object.fromEntries((fields ?? []).filter((field) => field.id && field.default !== undefined)
    .map((field) => [field.id, field.default]));
}

function validSetting(field, value) {
  if (value === null) return false;
  switch (field.type) {
    case "checkbox": return typeof value === "boolean";
    case "range": case "number": return typeof value === "number" && Number.isFinite(value) &&
      (field.min === undefined || value >= field.min) && (field.max === undefined || value <= field.max);
    case "select": case "radio": return field.options?.some((option) => option.value === value);
    case "color": return typeof value === "string" && /^#[0-9a-f]{3,8}$/i.test(value);
    case "color_background": return typeof value === "string" &&
      /^(?:#[0-9a-f]{3,8}|(?:linear|radial)-gradient\([0-9a-z(),.% #+-]+\)|transparent)$/i.test(value);
    case "image_picker": case "video": return Number.isInteger(value) && value >= 0;
    case "url": return value === "" || safeUrl(value) !== "";
    case "liquid": return false;
    default: return typeof value === "string";
  }
}

export function settings(fields, base, presentation, content = {}) {
  const definitions = new Map((fields ?? []).filter((field) => field.id).map((field) => [field.id, field]));
  const result = { ...defaultSettings(fields), ...Object.fromEntries(Object.entries(base ?? {}).filter(([id]) => definitions.has(id))) };
  for (const [id, value] of Object.entries(presentation ?? {})) {
    const field = definitions.get(id);
    if (field && validSetting(field, value)) result[id] = value;
  }
  for (const [id, value] of Object.entries(content)) {
    // A missing content value must clear mentor example copy rather than reveal a schema default.
    const field = definitions.get(id);
    if (value === undefined || value === null) delete result[id];
    else if (field?.type === "richtext" || field?.type === "inline_richtext") result[id] = cleanHtml(value);
    else result[id] = value;
  }
  return result;
}
