import { parseThemeJson } from "./source.mjs";

const embedId = "17754088914158789468";
const embedType = "shopify://apps/easysell-cod-form/blocks/app-embed/7bfd0a95-6839-4f02-b2ee-896832dbe67e";

export function withEasySellEmbed(settings) {
  if (!settings) return null;
  const data = parseThemeJson(settings);
  if (!data.current || typeof data.current !== "object" || Array.isArray(data.current)) return settings;
  const blocks = { ...data.current.blocks };
  const ids = Object.keys(blocks).filter(id =>
    typeof blocks[id]?.type === "string" && blocks[id].type.startsWith("shopify://apps/easysell-cod-form/"));
  const [id, ...duplicateIds] = ids;
  if (id && duplicateIds.length === 0 && blocks[id].disabled === false) return settings;
  if (id) blocks[id] = { ...blocks[id], disabled: false };
  else blocks[embedId] = { type: embedType, disabled: false, settings: {} };
  for (const duplicateId of duplicateIds) delete blocks[duplicateId];
  data.current.blocks = blocks;
  return JSON.stringify(data, null, 2);
}
