import { buildProductPayload } from "./payload.mjs";

const defaultSection = (type, content) => ({
  id: "dropflex-publish-" + type, type, content, enabled: true, region: "product_main",
});

export function prepareProductPublication(product, theme, { checkout, price, fileGids, ownerId }) {
  const sections = [...product.pdp.sections];
  const identity = sections.find((section) => section.enabled && section.type === "identity");
  const title = identity?.content.title_override?.trim() || product.title;
  const bundle = checkout === "easysell_bundle";
  const pricing = sections.findIndex((section) => section.enabled && section.type === "pricing_packs");
  const purchase = sections.findIndex((section) => section.enabled && section.type === "purchase_trust");
  const priceBlock = defaultSection("pricing_packs", { show_price: true, pack_ids: [] });
  if (pricing < 0) sections.splice(purchase < 0 ? sections.length : purchase, 0, priceBlock);
  else if (bundle) sections[pricing] = { ...sections[pricing], content: { ...sections[pricing].content, pack_ids: [], provider: undefined } };
  if (purchase < 0 && !sections.some((section) => section.type === "purchase_trust")) {
    sections.push(defaultSection("purchase_trust", {
      cta: { action: "add_to_cart", label: bundle ? "Pedir mi kit" : "Agregar al carrito" },
    }));
  }

  return buildProductPayload({ ...product, title, price, pdp: { ...product.pdp, sections } },
    theme, { fileGids, ownerId, checkout });
}

export function variantChanges(variants, { price, availability }, money) {
  return variants.map((variant) => ({
    id: variant.id,
    ...(price && variants.length === 1 && money(variant.price) !== price ? {
      price,
      ...(variant.compareAtPrice && Number(variant.compareAtPrice) <= Number(price) ? { compareAtPrice: null } : {}),
    } : {}),
    ...(availability === "supplier" && (variant.inventoryItem.tracked || variant.inventoryPolicy !== "CONTINUE") ? {
      inventoryPolicy: "CONTINUE", inventoryItem: { tracked: false },
    } : {}),
  })).filter((variant) => Object.keys(variant).length > 1);
}
