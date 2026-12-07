import template from "@/lib/shopify/themes/DropPulse/templates/product.json";

const sections = template.sections as Record<string, { type: string }>;

/** Composición inicial de Shopify, compartida por preview y discovery. */
export const PDP_BODY_ORDER = template.order
  .map(key => sections[key].type)
  .filter(type => type.startsWith("df-"))
  .map(type => type.slice(3));

export const PDP_COMPONENT_BODY_ORDER = PDP_BODY_ORDER.filter(id => id !== "offer-ticker");

const details = template.sections.main.blocks["product-details"];
export const PDP_HERO_ORDER = details.block_order.flatMap(key => {
  const block = details.blocks[key as keyof typeof details.blocks];
  return "disabled" in block && block.disabled ? [] : [block.type.replace(/^df-/, "")];
});
