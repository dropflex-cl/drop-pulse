import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { test } from "node:test";
import { toLiquidHtmlAST } from "@shopify/liquid-html-parser";
import { productAccentOptions } from "../../products/accent.mjs";
import { decorativeIcons } from "../../products/decorative-icons.mjs";
import { checkShrineArchive } from "../../../scripts/check-shrine.mjs";
import { readTheme, writeThemeArchive } from "./source.mjs";
import { themeLayoutPath, themeSchemaPath, themeSettingsPath, themeTemplatePath, withChristmasSetting } from "./theme.mjs";
import { buildShrineFiles, isShrineUpdateFile, prepareShrineUpdate, readShrineUpdateFiles } from "./release.mjs";
import { withEasySellEmbed } from "./easysell.mjs";
import { restoreVisitDeadline } from "./assets/df-shrine-countdown.mjs";
import { reconcileEasySellPacks } from "./assets/df-shrine-purchase.mjs";
import { themeFileMatches } from "./revision.mjs";
import { buildProductPayload, validator } from "./payload.mjs";
import { contrast, defaultAccent, landingPalette, layeredAccent, readableText } from "./palette.mjs";
import { token } from "./values.mjs";
import { publicationSale } from "../../products/publication.ts";
import { readSavedPricing } from "../../products/pricing.ts";
import { prepareProductPublication } from "./publication.mjs";

const root = resolve(import.meta.dirname, "../../..");
const configuredArchive = process.env.DROPFLEX_SHRINE_TEST_ZIP;
const archive = configuredArchive ?? resolve(root, "../documentation/ShrineEnry/ShrineEnry-PRO.zip");
const theme = configuredArchive || existsSync(archive) ? readTheme(archive) : undefined;
const withMentorTheme = { skip: !theme && "Configura DROPFLEX_SHRINE_TEST_ZIP para probar con el ZIP de ShrineEnry PRO." };
const contract = JSON.parse(await readFile(resolve(root, "docs/product.json"), "utf8"));
const validate = validator(contract);
const source = () => structuredClone(contract.examples[0]);
const find = (product, type) => product.pdp.sections.find((section) => section.type === type);

function readyProduct() {
  const product = source();
  const fileGids = Object.fromEntries(Object.entries(product.pdp.media).map(([id, media], index) =>
    [id, "gid://shopify/" + (media.type === "video" ? "Video" : "MediaImage") + "/" + (index + 1)]));
  product.pdp.campaigns.launch.status = "active";
  const pack = product.pdp.packs.pair;
  Object.assign(pack, { received_units: 2, gifts: [], price: 37980, unit_price: 18990 });
  find(product, "pricing_packs").content.provider = "shopify_native";
  return { product, fileGids };
}

test("validates the normalized product contract independently of the theme archive", () => {
  assert.equal(validate(source()), true);
});

test("derives distinct tones and readable text from any valid accent", () => {
  const fallback = landingPalette();
  assert.equal(fallback.brand, defaultAccent);
  assert.deepEqual(landingPalette("red; background: blue"), fallback);
  assert.equal(landingPalette(" AbC ").brand, "#aabbcc");
  for (const input of [defaultAccent, "#1646c7", "#fc0", "#fff", "#000", "#eee"]) {
    const { secondary, white, paper, tint, accent, button, onButton, ink, mutedInk, gradientShade, ribbons, secondaryHighlight } = landingPalette(input);
    const { front, back, frontText, backText } = ribbons;
    assert.equal(front, secondary);
    assert.ok(contrast(front, back) >= 3);
    assert.ok(contrast(accent, gradientShade) <= 1.5);
    assert.equal(new Set([white, paper, tint, accent]).size, 4);
    assert.ok(contrast(button, white) >= 3);
    for (const [foreground, background] of [[onButton, button], [white, accent], [accent, tint], [ink, tint], [mutedInk, paper],
      [tint, gradientShade], [frontText, front], [backText, back], [secondaryHighlight, accent], [secondaryHighlight, gradientShade]]) {
      assert.ok(contrast(foreground, background) >= 4.5, `${input}: ${foreground} on ${background}`);
    }
  }
});

test("keeps the product editor's accent presets readable in the swatches and storefront", () => {
  for (const { hex, secondary, name } of productAccentOptions) {
    const palette = landingPalette(hex);
    const { brand, button, onButton, paper, tint, ribbons, waves, accent, gradientShade } = palette;
    assert.equal(brand, hex, name);
    assert.equal(palette.secondary, secondary, name);
    assert.equal(ribbons.front, secondary, name);
    assert.ok(contrast(ribbons.front, ribbons.back) >= 3, name);
    assert.ok(contrast(ribbons.frontText, secondary) >= 4.5, name);
    assert.equal(waves.primary.base, hex, name);
    assert.equal(waves.secondary.base, secondary, name);
    for (const { base, layer, label, labelText } of Object.values(waves)) {
      assert.notEqual(base, layer, name);
      assert.ok(contrast(label, base) >= 3, name);
      assert.ok(contrast(labelText, label) >= 4.5, name);
    }
    assert.ok(contrast(tint, gradientShade) >= 4.5, name);
    assert.ok(contrast(accent, gradientShade) <= 1.5, name);
    assert.ok(contrast(readableText(hex), hex) >= 4.5, name);
    assert.ok(contrast(onButton, button) >= 4.5, name);
    assert.ok(contrast(button, paper) >= 3, name);
    assert.ok(contrast(button, tint) >= 3, name);
  }
});

test("uses a stored secondary in highlights while keeping large backgrounds in the accent's color family", () => {
  const stored = landingPalette("#1f4bd8", " 1A9 ");
  const suggested = landingPalette("#1f4bd8");
  assert.equal(stored.secondary, "#11aa99");
  assert.equal(stored.ribbons.front, stored.secondary);
  assert.ok(contrast(stored.ribbons.front, stored.ribbons.back) >= 3);
  assert.equal(stored.gradientShade, suggested.gradientShade);
  assert.deepEqual(stored.waves.primary, suggested.waves.primary);
  assert.notDeepEqual(stored.waves.secondary, suggested.waves.secondary);
  assert.ok(contrast(stored.ribbonMark, stored.ink) >= 4.5);
  assert.deepEqual(landingPalette("#1f4bd8", "invalid"), suggested);
});

test("builds one alternate template from the supplied theme, with valid Shopify Liquid", withMentorTheme, async () => {
  const generated = await buildShrineFiles(theme);
  for (const [name, source] of Object.entries(generated)) {
    if (name.endsWith(".liquid")) assert.doesNotThrow(() => toLiquidHtmlAST(source, { mode: "strict" }), name);
    if (name.endsWith(".json")) assert.doesNotThrow(() => JSON.parse(source), name);
  }
  assert.ok(!Object.hasOwn(generated, "templates/product.json"));
  assert.match(generated["layout/theme.liquid"], /template.suffix == 'dropflex'/);
  assert.doesNotMatch(generated["layout/theme.liquid"], /ceio\.store/);
  assert.match(generated["snippets/df-shrine-comparison.liquid"], /ppc-mark ppc-yes/);
  assert.match(generated["snippets/df-shrine-faq.liquid"], /for block in df_blocks/);
  assert.match(generated["snippets/df-shrine-entry.liquid"],
    /assign df_files = product\.metafields\.dropflex\.shrine_files\.value \| reverse \| reverse/);
  const journey = generated["snippets/df-shrine-journey.liquid"];
  assert.match(journey, /assign df_index = df_b_image[\s\S]*assign df_b_image = df_files\[df_index\]/);
  assert.match(journey, /\.prb-arrow \{[^}]*bottom: 2px;/);
  assert.match(journey, /\.prb-arrow \{[^}]*bottom: calc\(var\(--prb-overlap\) \+ 6px\);/);
  assert.doesNotMatch(journey, /\.prb-arrow \{[^}]*\btop:/);
  assert.match(journey, /70 140"\/>\s*<path class="prb-head-a" d="M[^"]+ L 70 140 L/);
  assert.match(generated["sections/df-shrine-main.liquid"], /assign df_blocks = df_document.main.blocks/);
  assert.match(generated["sections/df-shrine-main.liquid"], /--color-button-text:.*df_button_text/);
  assert.match(generated["snippets/df-shrine-buy-buttons.liquid"], /<span id="es-form-hook"><\/span>/);
  assert.match(generated["snippets/df-shrine-buy-buttons.liquid"], /--color-button-text:.*df_button_text/);
  assert.match(generated["snippets/df-shrine-buy-buttons.liquid"], /data-df-shrine-colored/);
  const separator = generated["snippets/df-shrine-animated-separator.liquid"];
  assert.match(separator, /\.esp-band \{[\s\S]*?background: \{\{ s\.band_color \}\};/);
  assert.match(separator, /\.esp-w2 \{ fill: \{\{ s\.band_color_2 \}\}/);
  assert.doesNotMatch(separator, /linear-gradient\([^;]*s\.band_color/);
  assert.match(generated["snippets/df-shrine-offer-ticker.liquid"], /--df-shrine-offer-bg:.*front_bg/);
  for (const name of ["announcement-bar", "animated-separator", "faq", "community", "offer-ticker"]) {
    const snippet = generated[`snippets/df-shrine-${name}.liquid`];
    assert.match(snippet, /assign df_icon = product\.metafields\.dropflex\.shrine_pdp\.value\.decorative_icon/);
    assert.match(snippet, /render 'df-shrine-decorative-icon', name: df_icon/);
  }
  const icon = generated["snippets/df-shrine-decorative-icon.liquid"];
  assert.deepEqual([...icon.matchAll(/when '([a-z]+)'/g)].map(([, key]) => key), Object.keys(decorativeIcons));
  assert.match(generated["snippets/df-shrine-buy-buttons.liquid"], /show_dynamic_checkout and df_landing == false/);
  assert.match(generated["snippets/df-shrine-buy-buttons.liquid"], /df_bundle %}hidden inert data-df-shrine-bundle-native/);
  assert.match(generated["snippets/df-shrine-buy-buttons.liquid"], /if df_bundle or product.selected_or_first_available_variant.available == false/);
  assert.match(generated["assets/df-shrine-purchase.js"], /!this.bundle && this.trigger && variant\?\.available/);
  assert.doesNotMatch(generated["snippets/df-shrine-landing-header.liquid"], /href=/);
  assert.match(generated["sections/df-shrine-header.liquid"], new RegExp(
    "df_document.accent \\| default: product.metafields.dropflex.accent.value \\| default: '" + defaultAccent + "'"));
  const header = generated["snippets/df-shrine-landing-header.liquid"];
  assert.match(header, /logo == blank and shop\.permanent_domain == 'qs060z-e7\.myshopify\.com'[\s\S]*render 'df-shrine-datazo-logo', accent: accent/);
  assert.match(header, /logo \| default: settings\.logo/);
  const logo = generated["snippets/df-shrine-datazo-logo.liquid"];
  assert.match(logo, /assign df_accent = accent \| color_to_hex/);
  assert.match(logo, /class="df-brand-logo__word"/);
  assert.ok(isShrineUpdateFile("snippets/df-shrine-datazo-logo.liquid"));
  assert.match(generated["snippets/df-shrine-landing-footer.liquid"], /for policy in shop.policies/);
  assert.match(generated["layout/theme.liquid"], /template.suffix == 'dropflex'[^]*ES_IS_PAGEBUILDER[^]*content_for_header/);
  assert.doesNotMatch(generated["layout/theme.liquid"], /df-landing-redirect|location\.replace/);
});

test("publishes one validated decorative icon and restores the template defaults on reset", withMentorTheme, () => {
  const { product, fileGids } = readyProduct();
  const publishedIcon = () => {
    const { metafields } = buildProductPayload(product, theme, { fileGids });
    return JSON.parse(metafields.find(({ key }) => key === "shrine_pdp").value).decorative_icon;
  };
  assert.deepEqual(contract.$defs.pdp.properties.appearance.properties.decorative_icon.enum, [null, ...Object.keys(decorativeIcons)]);
  assert.equal(publishedIcon(), undefined);
  product.pdp.appearance.decorative_icon = "droplet";
  assert.ok(validate(product), JSON.stringify(validate.errors));
  assert.equal(publishedIcon(), "droplet");
  product.pdp.appearance.decorative_icon = null;
  assert.ok(validate(product), JSON.stringify(validate.errors));
  assert.equal(publishedIcon(), undefined);
  product.pdp.appearance.decorative_icon = "constructor";
  assert.equal(validate(product), false);
  assert.equal(publishedIcon(), undefined);
});

test("Christmas is opt-in on the DropFlex template and loads decorations only when enabled", withMentorTheme, async () => {
  const files = await buildShrineFiles(theme);
  const definitions = JSON.parse(files[themeSchemaPath]).flatMap(group => group.settings ?? []);
  const options = definitions.filter(item => item.id === "df_christmas");
  assert.equal(options.length, 1);
  assert.equal(options[0].type, "checkbox");
  assert.equal(options[0].default, false);
  assert.equal(JSON.parse(files[themeSettingsPath]).current.df_christmas ?? false, false);
  assert.match(files[themeLayoutPath], /template.suffix == 'dropflex' %}[^]*?sections 'df-shrine-header-group'/);
  assert.match(files["sections/df-shrine-header.liquid"],
    /{% if settings.df_christmas %}{% render 'df-shrine-christmas' %}{% endif %}/);
  assert.doesNotMatch(files[themeLayoutPath], /df-shrine-christmas/);
  const trim = files["snippets/df-shrine-christmas.liquid"];
  assert.match(trim, /'df-shrine-christmas.css' \| asset_url \| stylesheet_tag/);
  assert.match(trim, /aria-label="Ocultar nieve"/);
  assert.match(trim, /class="df-xmas__snow" aria-hidden="true"/);
  const css = files["assets/df-shrine-christmas.css"];
  assert.match(css, /\.df-xmas__snow\s*\{\s*pointer-events: none/);
  assert.match(css, /@media \(prefers-reduced-motion: no-preference\)[^]*animation: df-xmas-fall/);
  for (const name of ["offer-ticker", "animated-separator"]) {
    assert.match(files[`snippets/df-shrine-${name}.liquid`], /if settings.df_christmas and df_icon == blank\s+assign df_icon = 'gift'/);
  }
});

test("installing Christmas on an existing store preserves its schema and saved choice across upgrades", () => {
  const merchant = { type: "checkbox", id: "custom", label: "Personalizado", default: true };
  const schema = JSON.stringify([{ name: "DropFlex", settings: [merchant] }]);
  const settings = JSON.stringify({ current: { df_christmas: true, custom: false } });
  const files = prepareShrineUpdate({}, null, settings, schema);
  const groups = JSON.parse(files[themeSchemaPath]);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].settings[0], merchant);
  assert.equal(groups[0].settings[1].id, "df_christmas");
  assert.equal(withChristmasSetting(files[themeSchemaPath]), files[themeSchemaPath]);
  const saved = JSON.parse(files[themeSettingsPath]).current;
  assert.equal(saved.df_christmas, true);
  assert.equal(saved.custom, false);
  assert.throws(() => withChristmasSetting("invalid JSON"), SyntaxError);
  assert.throws(() => withChristmasSetting('[{"settings":[{"type":"text","id":"df_christmas"}]}]'), /otro tipo/);
});

test("enables the single EasySell embed in place and leaves the merchant's other settings", () => {
  const legacy = { current: { logo_width: 160, blocks: {
    my_app: { type: "shopify://apps/easysell-cod-form/blocks/app-embed/id", disabled: true, settings: { a: 2 } },
    unrelated: { type: "shopify://apps/another-app", settings: { enabled: true } },
  } }, presets: { brand: { logo_width: 220 } } };
  const enabled = withEasySellEmbed(JSON.stringify(legacy));
  const updated = JSON.parse(enabled);
  assert.equal(updated.current.blocks.my_app.disabled, false);
  assert.deepEqual(updated.current.blocks.my_app.settings, { a: 2 });
  assert.deepEqual(updated.current.blocks.unrelated, legacy.current.blocks.unrelated);
  assert.deepEqual(updated.presets, legacy.presets);
  assert.equal(withEasySellEmbed(enabled), enabled);
});

test("publishes EasySell price expectations without creating Shopify quantity blocks", withMentorTheme, () => {
  const { product, fileGids } = readyProduct();
  find(product, "pricing_packs").content.provider = "easysell";
  product.pdp.packs.pair.price = 34990;
  assert.equal(validate(product), true);
  const result = buildProductPayload(product, theme, { fileGids });
  assert.equal(result.ready, true, JSON.stringify(result.issues));
  assert.equal(result.document.main.purchase_packs.offers.find(pack => pack.units === 2).price, 3499000);
  assert.ok(!result.document.main.blocks.some(block => block.type === "quantity_selector"));
});

test("publishes the ordered purchase summary from MCP content and keeps legacy benefits", withMentorTheme, () => {
  const { product, fileGids } = readyProduct();
  const identity = find(product, "identity");
  identity.content = { rating_summary: { value: 4.8, scale: 5 }, rating_target_section_id: find(product, "benefits").id };
  const benefits = find(product, "benefits");
  benefits.content = {
    items: [
      { id: "first", text: "Uso diario", icon: { symbol: "✨" } },
      { id: "second", text: "Fácil <limpieza>", icon: { image_id: "gallery-01", label: "Gota" } },
    ],
    source_html: "<p>Texto anterior</p><script>ignore()</script>",
  };
  const pricing = find(product, "pricing_packs");
  pricing.content.native_badge = { text: "Ahorra [percentage]" };
  pricing.content.badge_icons = [{ symbol: "redeem" }];
  assert.equal(validate(product), true, JSON.stringify(validate.errors));

  const planFor = () => buildProductPayload(product, theme, { fileGids });
  const plan = planFor();
  const { blocks } = JSON.parse(plan.metafields.find(({ key }) => key === "shrine_pdp").value).main;
  const summary = blocks.filter(({ type }) => ["title", "rating_stars", "emoji_benefits", "price"].includes(type));
  assert.deepEqual(summary.map(({ type }) => type), ["title", "rating_stars", "emoji_benefits", "price"]);
  const [, rating, bullets, price] = summary;
  assert.equal(rating.settings.label, "4,8 / 5");
  assert.equal(rating.settings.scroll_id, "#" + bullets.anchor);
  assert.equal(bullets.settings.benefits, "<p>✨ Uso diario</p><p>Fácil &lt;limpieza&gt;</p>");
  assert.deepEqual(bullets.settings.df_items, [
    { text: "Uso diario", symbol: "✨" },
    { text: "Fácil <limpieza>", image: bullets.settings.df_items[1].image, icon_label: "Gota" },
  ]);
  const files = JSON.parse(plan.metafields.find(({ key }) => key === "shrine_files").value);
  assert.equal(files[bullets.settings.df_items[1].image], fileGids["gallery-01"]);
  assert.equal(price.settings.displayed_badge, "custom");
  assert.equal(price.settings.custom_badge_text, "[icon_1] Ahorra [percentage]");

  benefits.content.items = [];
  pricing.presentation = { main_product_price: { displayed_badge: "none" } };
  const legacy = planFor().document.main.blocks;
  assert.equal(legacy.find(({ type }) => type === "emoji_benefits").settings.benefits, "<p>Texto anterior</p>");
  assert.equal(legacy.find(({ type }) => type === "price").settings.displayed_badge, "none");
});

test("prepares a kit draft with an ordered gallery, its approved title and no native quantity offers", withMentorTheme, () => {
  const { product, fileGids } = readyProduct();
  product.pdp.sections = product.pdp.sections.filter(({ type }) => ["gallery", "identity", "description"].includes(type));
  find(product, "identity").content.title_override = "Kit Alfombra y Manilla";
  const options = { checkout: "easysell_bundle", ownerId: product.user_id, price: 29990 };
  const draft = prepareProductPublication(product, theme, options);
  assert.ok(draft.pending_media.length > 0);
  assert.deepEqual(draft.issues, []);
  const plan = prepareProductPublication(product, theme, { ...options, fileGids });
  assert.equal(plan.ready, true);
  assert.equal(plan.native.title, "Kit Alfombra y Manilla");
  assert.equal(plan.document.main.checkout_mode, "easysell_bundle");
  assert.equal(plan.document.main.purchase_packs, undefined);
  assert.ok(plan.document.main.blocks.some(({ type }) => type === "price"));
  assert.ok(plan.document.main.blocks.some(({ type }) => type === "buy_buttons"));
  const gallery = find(product, "gallery");
  const featured = gallery.content.items.find((item) => item.id === gallery.content.featured_item_id);
  assert.equal(plan.native.gallery[0], fileGids[(featured ?? gallery.content.items[0]).media_id]);
  assert.equal(find(product, "purchase_trust"), undefined);
});

const variant = (id, name = "Title", value = "Default Title") => ({
  id, selectedOptions: [{ name, value }], price: "19990.00", compareAtPrice: null,
});

test("publishes a pack link as a working native purchase with automatic EasySell quantity offers", withMentorTheme, () => {
  const { product, fileGids } = readyProduct();
  const pricing = find(product, "pricing_packs");
  const buy = find(product, "purchase_trust");
  delete pricing.content.provider;
  product.pdp.packs.pair.price = 34990;
  buy.content.cta = { action: "scroll_to_section", target_section_id: pricing.id, label: "Elegir mi pack" };
  const original = structuredClone(product);
  const prepare = () => prepareProductPublication(product, theme, { fileGids, price: product.price, checkout: "standard" });
  const plan = prepare();
  assert.deepEqual(product, original);
  assert.equal(plan.ready, true, JSON.stringify(plan.issues));
  const main = plan.document.main;
  assert.equal(main.pack_provider, "easysell");
  assert.deepEqual(main.purchase_packs.offers.map(({ units, price }) => [units, price]), [[1, 1899000], [2, 3499000]]);
  const button = main.blocks.find(block => block.type === "buy_buttons");
  assert.equal(button.settings.skip_cart, false);
  assert.equal(button.settings.df_label, "Agregar al carrito");
  assert.equal(plan.document.body.find(s => s.type === "journey").settings.button_link, "#" + button.anchor);
  pricing.enabled = false;
  assert.ok(prepare().issues.some(issue => issue.code === "unsupported_native_purchase_cta"));
  pricing.enabled = true;
  buy.content.cta.target_section_id = "missing";
  assert.ok(prepare().issues.some(issue => issue.code === "unsupported_native_purchase_cta"));
  buy.content.cta = { action: "checkout", label: "Comprar" };
  assert.equal(prepare().document.main.blocks.find(block => block.type === "buy_buttons").settings.skip_cart, true);
  product.pdp.packs.pair.received_units = 3;
  assert.ok(prepare().issues.some(issue => issue.code === "shopify_pack_provider_required"));
});

test("applies saved pricing to a single supplier-managed variant without changing the source", withMentorTheme, () => {
  const { product } = readyProduct();
  product.pdp.sections = product.pdp.sections.filter(s => s.type === "identity");
  delete product.pdp.packs;
  const original = structuredClone(product);
  const plan = readSavedPricing({ currency: "CLP", settings: {
    unit_cost: 3900, avg_shipping_cost: 8000, purchase_cost_limit: 4500, confirmation_rate: 70, delivery_rate: 70,
    extra_unit_discount: 35, sale_price: 24990, compare_at_price: 32990,
  } }, "CLP");
  const sale = publicationSale(product, plan, [variant("base")], false, 0);
  assert.deepEqual(sale.productSet.variants, [{
    id: "base", optionValues: [{ optionName: "Title", name: "Default Title" }],
    price: "24990", compareAtPrice: "32990", inventoryPolicy: "CONTINUE", inventoryItem: { tracked: false },
  }]);
  assert.deepEqual(sale.summary.packs.map(p => p.price), [24990, 41990, 57990]);
  const payload = prepareProductPublication({ ...product, pdp: sale.pdp }, theme, { price: sale.summary.price });
  assert.deepEqual(payload.issues, []);
  assert.deepEqual(payload.document.main.purchase_packs.offers.map(p => p.price), [2499000, 4199000, 5799000]);
  assert.deepEqual(product, original);
  const kit = publicationSale(product, plan, [variant("base")], true, 0);
  assert.equal(kit.summary.price, 19990);
  assert.deepEqual(kit.summary.packs, []);
});

test("migrates only known legacy quantity variants and never selects a color or size by position", () => {
  const product = { currency: "CLP", price: 26990, pdp: { sections: [] } };
  const single = variant("base", "Pack", "1 unidad");
  const pair = variant("pair", "Pack", "2 unidades");
  const sale = publicationSale(product, null, [pair, single], false, 0);
  assert.equal(sale.summary.legacyPacks, true);
  assert.equal(sale.productSet.variants.length, 1);
  assert.equal(sale.productSet.variants[0].id, single.id);
  assert.equal(sale.productSet.variants[0].price, "26990");
  assert.equal(sale.productSet.variants[0].compareAtPrice, null);
  for (const variants of [[pair], [variant("blue", "Color", "Azul")], [single, variant("kit", "Pack", "Kit")]]) {
    assert.throws(() => publicationSale(product, null, variants, false, 0), /variantes propias/);
  }
  assert.throws(() => publicationSale({ ...product, price: 0 }, null, [single], false, 0), /precio de venta/);
});

test("only displays valid EasySell offers at the same price as the published pack plan", () => {
  const options = {
    currency: "CLP", unitPrice: 1899000, unitCompareAt: 2499000, formType: "popup",
    offer: { offers: [
      { quantity: 1 },
      { quantity: 2, discount: { type: "fixed_amount", value: 2990 } },
      { quantity: 3, discount: { type: "percentage", value: 15 } },
    ] },
    plan: { currency: "CLP", default_id: "pair", show_compare_at: true, offers: [
      { id: "single", units: 1, price: 1899000, compare_at: 2499000 },
      { id: "pair", units: 2, price: 3499000, compare_at: 3798000 },
      { id: "triple", units: 3, price: 4899000 },
    ] },
  };
  const result = reconcileEasySellPacks(options);
  assert.deepEqual(result.map(pack => [pack.units, pack.price, pack.preferred]),
    [[1, 1899000, false], [2, 3499000, true]]);
  assert.equal(reconcileEasySellPacks({ ...options, plan: null }).length, 3);
  assert.deepEqual(reconcileEasySellPacks({ ...options, embedded: true }), []);
  assert.deepEqual(reconcileEasySellPacks({ ...options, currency: "USD" }), []);
  assert.deepEqual(reconcileEasySellPacks({ ...options, offer: { offers: [
    { quantity: 1, preselected: true }, ...options.offer.offers.slice(1),
  ] } }), []);
});

test("replaces the release ZIP after a change and rebuilds identical releases deterministically", withMentorTheme, async (t) => {
  const dir = await mkdtemp(resolve(tmpdir(), "dropflex-shrine-release-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = resolve(dir, "theme.zip");
  const generated = await buildShrineFiles(theme);
  const first = await writeThemeArchive(theme, generated, path);
  assert.deepEqual(await writeThemeArchive(theme, generated, path), first);

  const snippet = "snippets/df-shrine-support.liquid";
  generated[snippet] += "\n{% comment %}Updated release{% endcomment %}";
  const updated = await writeThemeArchive(theme, generated, path);
  assert.notDeepEqual(updated, first);
  assert.deepEqual(await readFile(path), Buffer.from(updated));
  const rebuilt = readTheme(path);
  assert.equal(rebuilt.read(snippet), generated[snippet]);
  assert.equal(rebuilt.read("templates/product.json"), theme.read("templates/product.json"));
  const managed = Object.fromEntries(Object.entries(generated).filter(([filename]) => isShrineUpdateFile(filename)));
  assert.ok(!Object.hasOwn(managed, "sections/main-product.liquid"));
  assert.deepEqual(readShrineUpdateFiles(updated), managed);
});

test("updates managed files from the release even when Shopify's layout was modified or removed", withMentorTheme, async (t) => {
  const dir = await mkdtemp(resolve(tmpdir(), "dropflex-shrine-update-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = resolve(dir, "theme.zip");
  const generated = await buildShrineFiles(theme);
  const release = readShrineUpdateFiles(await writeThemeArchive(theme, generated, path));
  const layout = release[themeLayoutPath];
  const changedLayout = layout.replace("df_document.header", "df_document.changed_header");
  assert.notEqual(changedLayout, layout);
  const settings = { current: { logo: "shopify://shop_images/store-logo.png", accent_color: "#aabbcc" } };
  const updated = prepareShrineUpdate(release, changedLayout, JSON.stringify(settings));
  assert.equal(updated[themeLayoutPath], layout);
  assert.equal(updated[themeTemplatePath], generated[themeTemplatePath]);
  const { blocks, ...current } = JSON.parse(updated[themeSettingsPath]).current;
  assert.deepEqual(current, settings.current);
  assert.equal(Object.values(blocks)[0].disabled, false);

  assert.deepEqual(prepareShrineUpdate(release, null, null), release);
  assert.deepEqual(prepareShrineUpdate(release, layout.replace("type=\"module\"", "type='module'"), "invalid JSON"), release);
  const merchantLayout = layout + "\n<!-- Merchant code -->\n";
  const existing = prepareShrineUpdate(release, merchantLayout, updated[themeSettingsPath]);
  assert.deepEqual(existing, { ...release, [themeLayoutPath]: merchantLayout });
});

test("blocks a ZIP with Shopify syntax and import errors before replacing the last release", withMentorTheme, async (t) => {
  const dir = await mkdtemp(resolve(tmpdir(), "dropflex-shrine-invalid-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = resolve(dir, "theme.zip");
  const generated = await buildShrineFiles(theme);
  const previous = await writeThemeArchive(theme, generated, path);

  const main = "sections/df-shrine-main.liquid";
  const invalid = generated[main].replace("has_filtering: has_filtering, section: section", "has_filtering: has_filtering, section");
  assert.notEqual(invalid, generated[main]);
  generated[main] = invalid;
  generated["sections/df-shrine-test.liquid"] =
    '{% if product %}{% stylesheet %}.test{}{% endstylesheet %}{% endif %}\n' +
    '{% schema %}{"name":"Test","settings":[{"id":"size","label":"Size","type":"select","options":[{"value":"32","label":"32"}]}]}{% endschema %}';
  generated[themeTemplatePath] = JSON.stringify({
    sections: { check: { type: "df-shrine-test", settings: { size: 32 } } },
    order: ["check", "missing"],
  });

  await assert.rejects(writeThemeArchive(theme, generated, path, (bytes) => checkShrineArchive(theme, bytes, Object.keys(generated))),
    ({ message }) => {
      assert.match(message, /df-shrine-main\.liquid:\d+ LiquidSyntaxError: Syntax error in 'render' tag/);
      assert.match(message, /\.size debe ser una opción de texto/);
      assert.match(message, /\.order referencia «missing»/);
      assert.match(message, /{% stylesheet %} debe estar en el nivel superior/);
      return true;
    });
  assert.deepEqual(await readFile(path), Buffer.from(previous));
});

test("recognizes Shopify JSON formatting and detects missing or changed template files", () => {
  const filename = "templates/product.dropflex.json";
  const expected = '{"sections":{"main":{}},"order":["main"]}';
  const stored = '/* Generated by Shopify */\n{\n "order": ["main"], "sections": { "main": {} }\n}';
  assert.equal(themeFileMatches(filename, expected, { content: stored }), true);
  assert.equal(themeFileMatches(filename, expected, { content: '{"order":[]}' }), false);
  assert.equal(themeFileMatches(filename, expected, undefined), false);
});

test("maps the normalized document into native blocks, repeated mentor sections and Shopify file lists", withMentorTheme, () => {
  const { product, fileGids } = readyProduct();
  assert.equal(validate(product), true);
  const plan = buildProductPayload(product, theme, { fileGids });
  assert.equal(plan.ready, true, JSON.stringify(plan.issues));
  assert.equal(plan.document.header[0].settings.timer_mode, "fixed_end");
  const separators = plan.document.body.filter(({ type }) => type === "animated_separator");
  assert.equal(separators.length, 2);
  assert.notEqual(separators[0].id, separators[1].id);
  assert.equal(plan.document.body.find(({ type }) => type === "journey").blocks.length, 4);
  assert.equal(plan.document.body.find(({ type }) => type === "faq").blocks.length, 2);
  assert.equal(plan.document.body.find(({ type }) => type === "comparison").blocks[0].settings.product, true);
  const quantity = plan.document.main.blocks.find((block) => block.type === "quantity_selector");
  assert.equal(quantity.settings.option_2_quantity, 2);
  assert.equal(quantity.settings.option_3_quantity, 0);
  const sticky = plan.document.main.blocks.find((block) => block.type === "sticky_atc");
  assert.equal(sticky.settings.function, "scroll_#" + token("section", "buy"));
  const gallery = plan.metafields.find(({ key }) => key === "shrine_gallery");
  assert.deepEqual(JSON.parse(gallery.value), find(product, "gallery").content.items.map((item) => fileGids[item.media_id]));
  const footer = plan.document.store_footer.blocks.find(({ type }) => type === "link_list");
  assert.equal(footer.settings.df_links.length, 5);
});

test("publishes the product accent across Shrine sections while honoring local overrides", withMentorTheme, () => {
  const { product, fileGids } = readyProduct();
  const stored = "#2971C4";
  const secondary = "#F4D084";
  Object.assign(product.pdp.appearance.color_tokens, { brand: stored, secondary });
  assert.ok(validate(product), JSON.stringify(validate.errors));
  for (const type of ["community", "testimonials_video", "guarantee", "offer_ticker"]) {
    const section = find(product, type);
    section.enabled = true;
    delete section.presentation;
  }
  find(product, "faq").presentation = { theme: { accent_color: "#456D65" } };
  find(product, "community").presentation = { theme: { show_waves: false } };
  const { document, issues, metafields } = buildProductPayload(product, theme, { fileGids });
  const look = landingPalette(stored, secondary);
  const section = (type) => document.body.find((item) => item.type === type).settings;
  const block = (type) => document.main.blocks.find((item) => item.type === type).settings;
  assert.deepEqual(issues, []);
  assert.equal(document.accent, look.brand);
  assert.equal(document.header[0].settings.bg_1, look.gradientShade);
  assert.equal(look.gradientShade, landingPalette(stored).gradientShade);
  const { ribbons, waves } = look;
  assert.equal(ribbons.front, secondary.toLowerCase());
  assert.equal(document.header[0].settings.ribbon_bg, look.ink);
  assert.equal(document.header[0].settings.ribbon_star, look.ribbonMark);
  const separators = document.body.filter(({ type }) => type === "animated_separator");
  assert.deepEqual(separators.map(({ settings }) => [settings.band_color, settings.band_color_2]),
    [[waves.primary.base, waves.primary.layer], [waves.secondary.base, waves.secondary.layer]]);
  assert.equal(section("comparison").accent_color, look.tint);
  assert.equal(section("journey").bg_color, look.paper);
  assert.equal(section("faq").card_border, look.border);
  assert.equal(section("faq").accent_color, "#456D65");
  assert.equal(section("community").caption_color, look.ink);
  assert.equal(section("offer_ticker").front_bg, ribbons.front);
  assert.equal(section("offer_ticker").back_bg, ribbons.back);
  assert.equal(section("offer_ticker").front_text, ribbons.frontText);
  assert.equal(section("offer_ticker").back_text, ribbons.backText);
  const published = JSON.parse(metafields.find(({ key }) => key === "shrine_pdp").value);
  assert.equal(published.body.find(({ type }) => type === "offer_ticker").settings.front_bg, ribbons.front);
  assert.equal(section("guarantee").card_bg_2, look.accent);
  assert.equal(section("guarantee").card_bg, look.gradientShade);
  assert.equal(section("testimonials_video").verified_color, look.accent);
  assert.equal(block("buy_buttons").df_button_color, look.button);
  assert.equal(block("buy_buttons").df_button_text, look.onButton);
  assert.equal(block("sticky_atc").df_button_color, look.button);

  // These settings select the actual layouts and animations used by the storefront.
  assert.equal(section("offer_ticker").show_back, true);
  assert.equal(section("community").mode, "marquee");
  assert.equal(section("community").autoplay, true);
  assert.equal(section("community").show_waves, false);
  assert.equal(section("community").show_sticker, true);
  assert.equal(section("animated_separator").show_layers, true);
  assert.equal(section("animated_separator").band_height_mobile, 58);
  assert.equal(section("comparison").padding_top, 56);
  assert.equal(section("faq").title_size_mobile, 50);
  assert.equal(section("testimonials_video").mobile_width, 35);
  assert.equal(section("guarantee").padding_top, 48);
  const buyDefaults = theme.sections["main-product"].schema.blocks.find(({ type }) => type === "buy_buttons").settings;
  assert.equal(block("buy_buttons").enable_custom_color, buyDefaults.find(({ id }) => id === "enable_custom_color").default);

  delete product.pdp.appearance;
  const ticker = find(product, "offer_ticker");
  ticker.presentation = { enri_ticker_cintas: { front_bg: "#fdf0a6", back_text: "#ffffff", show_back: false } };
  const defaultPlan = buildProductPayload(product, theme, { fileGids });
  assert.equal(defaultPlan.document.accent, defaultAccent);
  const localTicker = defaultPlan.document.body.find(({ type }) => type === "offer_ticker").settings;
  assert.equal(localTicker.front_bg, "#fdf0a6");
  assert.equal(localTicker.back_bg, layeredAccent(defaultAccent, "#fdf0a6", null, landingPalette().secondary).back);
  assert.equal(localTicker.front_text, "#000000");
  assert.equal(localTicker.back_text, "#ffffff");
  assert.equal(localTicker.show_back, false);
  find(product, "animated_separator").enabled = false;
  const singleSeparator = buildProductPayload(product, theme, { fileGids }).document.body.find(({ type }) => type === "animated_separator");
  assert.equal(singleSeparator.settings.band_color, defaultAccent);
  assert.equal(defaultPlan.document.main.blocks.find((item) => item.type === "buy_buttons").settings.df_button_color, defaultAccent);
  find(product, "purchase_trust").presentation = { main_product_buy_buttons: { custom_color: "#3D2452", enable_custom_color: true } };
  const localPlan = buildProductPayload(product, theme, { fileGids });
  const localButton = localPlan.document.main.blocks.find((item) => item.type === "buy_buttons").settings;
  assert.equal(localButton.custom_color, "#3D2452");
  assert.equal(localButton.df_button_color, undefined);
  assert.equal(localButton.df_button_text, undefined);
});

test("layout changes use only product data and retain CTA targets and featured media", withMentorTheme, () => {
  const { product, fileGids } = readyProduct();
  const gallery = find(product, "gallery").content;
  gallery.featured_item_id = gallery.items[3].id;
  const first = product.pdp.sections.findIndex((section) => section.type === "comparison");
  const second = product.pdp.sections.findIndex((section) => section.type === "journey");
  [product.pdp.sections[first], product.pdp.sections[second]] = [product.pdp.sections[second], product.pdp.sections[first]];
  find(product, "faq").enabled = false;
  const plan = buildProductPayload(product, theme, { fileGids });
  const types = plan.document.body.map((section) => section.type);
  assert.ok(types.indexOf("journey") < types.indexOf("comparison"));
  assert.ok(!types.includes("faq"));
  assert.equal(plan.document.body.find((section) => section.type === "journey").settings.button_link, "#" + token("section", "buy"));
  assert.equal(plan.native.gallery[0], fileGids[gallery.items[3].media_id]);
});

test("withholds sample reviews and reports unresolved files or pack engines", withMentorTheme, () => {
  const product = source();
  find(product, "written_reviews").enabled = true;
  find(product, "faq").content.items[0].answer_html = "<p>Texto permitido</p><script>ignore()</script>";
  product.user_id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  product.cost = 1234;
  const plan = buildProductPayload(product, theme);
  assert.equal(plan.ready, false);
  assert.ok(plan.pending_media.some(({ id }) => id === "gallery-01"));
  assert.ok(plan.issues.some(({ code }) => code === "shopify_pack_provider_required"));
  assert.ok(!plan.document.body.some(({ type }) => type === "written_reviews"));
  const doc = JSON.parse(plan.metafields.find(({ key }) => key === "shrine_pdp").value);
  assert.equal(doc.body.find(({ type }) => type === "faq").blocks[0].settings.answer, "<p>Texto permitido</p>");
  assert.ok(!("user_id" in doc) && !("cost" in doc));
  assert.throws(() => buildProductPayload(product, theme, { ownerId: "another" }), /no pertenece/);
});

test("keeps sparse landings readable without inventing testimonials, FAQ media or guarantees", withMentorTheme, async () => {
  const { product, fileGids } = readyProduct();
  const faq = find(product, "faq");
  delete faq.content.stage_media_id;
  faq.content.show_stage = true;
  faq.presentation = { theme: { accent_color: "#456D65" } };
  const video = find(product, "testimonials_video");
  video.enabled = true;
  video.content.items = [];
  const reviews = find(product, "written_reviews");
  reviews.enabled = true;
  reviews.content.review_ids = [];
  reviews.content.empty_state = "<p>Todavía no hay reseñas verificadas.</p>";
  delete product.pdp.guarantee.days;
  delete find(product, "guarantee").content.unit_label;
  const plan = buildProductPayload(product, theme, { fileGids });
  const entry = (type) => plan.document.body.find((section) => section.type === type);
  assert.equal(plan.ready, true, JSON.stringify(plan.issues));
  assert.equal(entry("faq").settings.show_stage, false);
  assert.equal(entry("faq").settings.accent_color, "#456D65");
  assert.equal(entry("testimonials_video"), undefined);
  assert.equal(entry("guarantee").settings.big_number, "");
  assert.deepEqual(entry("written_reviews").blocks, []);
  assert.equal(entry("written_reviews").settings.df_intro, reviews.content.empty_state);
  const generated = await buildShrineFiles(theme);
  assert.doesNotMatch(generated["snippets/df-shrine-testimonials-video.liquid"], /b\.rating \| default: 5/);
  assert.match(generated["snippets/df-shrine-offer-ticker.liquid"], /df_settings\.timer_ends_at == blank/);
  assert.match(generated["snippets/df-shrine-guarantee.liquid"], /<h2 class="egt-topic">/);
});

test("publishes animated images alongside videos in the UGC carousel", withMentorTheme, async () => {
  const { product, fileGids } = readyProduct();
  const section = find(product, "testimonials_video");
  section.enabled = true;
  const videoId = Object.keys(product.pdp.media).find((id) => product.pdp.media[id].type === "video");
  product.pdp.media["ugc-animation"] = { type: "image", source: "url", url: "https://example.com/ugc.webp", mime_type: "image/webp" };
  fileGids["ugc-animation"] = "gid://shopify/MediaImage/98765";
  section.content.items = [
    { id: "demo", media_id: "ugc-animation", name: "Demostración referencial" },
    { id: "clip", media_id: videoId, poster_id: "gallery-01" },
  ];
  assert.equal(validate(product), true);
  const plan = buildProductPayload(product, theme, { fileGids });
  assert.equal(plan.ready, true, JSON.stringify(plan.issues));
  const [demo, clip] = plan.document.body.find(({ type }) => type === "testimonials_video").blocks;
  const files = JSON.parse(plan.metafields.find(({ key }) => key === "shrine_files").value);
  assert.equal(demo.settings.video, undefined);
  assert.equal(files[demo.settings.poster], fileGids["ugc-animation"]);
  assert.equal(demo.settings.verified, false);
  assert.equal(files[clip.settings.video], fileGids[videoId]);
  assert.equal(files[clip.settings.poster], fileGids["gallery-01"]);
  const generated = await buildShrineFiles(theme);
  const markup = generated["snippets/df-shrine-testimonials-video.liquid"];
  assert.match(markup, /elsif poster != ''[\s\S]*<img src="{{ poster }}"/);
  assert.match(markup, /s\.section_label \| escape/);
  assert.match(markup, /data-slide="{{ forloop\.index0 }}"/);
  assert.match(markup, /asset_url.*><\/script>/);
  assert.match(generated["assets/df-shrine-ugc.js"], /prefers-reduced-motion/);
});

test("the visit countdown preserves its first deadline through reload, expiry and product switches", () => {
  const values = new Map();
  const storage = { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) };
  const now = 1_800_000_000_000;
  const data = { productId: "1", sectionId: "banner", minutes: 4, now, storage };
  const initial = restoreVisitDeadline(data);
  assert.equal(initial.end, now + 240_000);
  assert.deepEqual(restoreVisitDeadline({ ...data, now: now + 30_000 }), initial);
  assert.deepEqual(restoreVisitDeadline({ ...data, now: now + 350_000 }), initial);
  const other = restoreVisitDeadline({ ...data, productId: "2", now: now + 30_000 });
  assert.notEqual(other.key, initial.key);
  assert.equal(other.end, now + 270_000);
  const campaignEnd = now + 90_000;
  assert.equal(restoreVisitDeadline({ ...data, campaignEnd }).end, campaignEnd);
  assert.equal(restoreVisitDeadline({ ...data, storage: undefined }).end, initial.end);
  assert.equal(restoreVisitDeadline({ ...data, minutes: 0 }), null);
});

test("publishes a visit countdown and upgrades the installed header hook in place", withMentorTheme, async () => {
  const { product, fileGids } = readyProduct();
  const announcement = find(product, "announcement_bar");
  delete announcement.content.campaign_id;
  announcement.content.counter = { mode: "loop", start_minutes: 4, reset_at_remaining_minutes: 0, on_expiry: "show_expired" };
  assert.equal(validate(product), true);
  const plan = buildProductPayload(product, theme, { fileGids });
  assert.equal(plan.ready, true, JSON.stringify(plan.issues));
  const [bar] = plan.document.header;
  assert.equal(bar.settings.timer_mode, "first_visit");
  assert.equal(bar.settings.start_minutes, 4);
  assert.equal(bar.expires, undefined);
  const release = await buildShrineFiles(theme);
  const layout = release[themeLayoutPath];
  const custom = "{% comment %}Configuración del comerciante{% endcomment %}";
  const previous = layout.replace("product: product, sticky: true", "product: product") + custom;
  const upgraded = prepareShrineUpdate(release, previous, "{}");
  assert.equal(upgraded[themeLayoutPath], layout + custom);
  assert.match(release["snippets/df-shrine-announcement-bar.liquid"], /data-product="{{ product.id }}"/);
});
