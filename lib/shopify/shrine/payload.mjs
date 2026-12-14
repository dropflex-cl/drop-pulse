import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { normalizeDecorativeIcon } from "../../products/decorative-icons.mjs";
import { filesForType } from "./source.mjs";
import { landingPalette, layeredAccent, readableText } from "./palette.mjs";
import { cleanHtml, escapeHtml, highlighted, htmlOf, keys, namespace, safeUrl, settings, textOf, token } from "./values.mjs";

const gidPattern = /^gid:\/\/shopify\/(MediaImage|Video|GenericFile|Model3d|ExternalVideo)\/[1-9]\d*$/;
const fileTypes = {
  image: "MediaImage", video: "Video", document: "GenericFile", model_3d: "Model3d", external_video: "ExternalVideo",
};
const sectionPresentation = {
  offer_ticker: "enri_ticker_cintas", written_reviews: "multicolumn",
};
function sectionColors({ ink, accent, mutedInk, paper, border, tint, white, gradientShade, ribbonMark, secondaryHighlight }) {
  return {
    announcement_bar: { bg_1: gradientShade, bg_2: accent, title_color: white, subtitle_color: tint,
      line_color: tint, phrase_bg: accent, phrase_text: white, ribbon_bg: ink, ribbon_text: white,
      ribbon_star: ribbonMark, button_bg: white, button_text_color: ink, number_color: white },
    comparison: { title_color: ink, highlight_color: accent, subtitle_color: mutedInk,
      card_color: gradientShade, card_color_2: accent, accent_color: tint,
      check_color: ink, button_color: accent },
    journey: { bg_color: paper, title_color: ink, highlight_color: accent,
      text_color: mutedInk, card_border: border, chip_process: ink, chip_result: accent,
      arrow_color: accent, button_color: accent },
    faq: { title_color: ink, accent_color: accent, text_color: mutedInk, card_border: border,
      stage_bg: gradientShade, stage_bg_2: accent, button_bg: accent },
    community: { bg_color: accent, bg_color_2: gradientShade, title_color: white, highlight_color: secondaryHighlight,
      text_color: white, caption_color: ink, button_bg: tint, button_color: ink },
    guarantee: { card_bg: gradientShade, card_bg_2: accent, accent_color: secondaryHighlight,
      text_soft: tint, button_color: ink },
    testimonials_video: { title_color: ink, name_color: ink, text_color: mutedInk,
      card_border: border, verified_color: accent, dot_active_color: accent },
    written_reviews: { title_highlight_color: accent },
  };
}

export function validator(schema) {
  const ajv = new Ajv2020({ strict: false, allErrors: true, multipleOfPrecision: 8 });
  addFormats(ajv);
  return ajv.compile(schema);
}

function createMedia(media, availableFiles, issues) {
  const files = [];
  const gallery = [];
  const pending = new Map();
  function resolve(id, expected, section) {
    if (id == null) return undefined;
    const asset = media[id];
    if (!asset || (expected && asset.type !== expected)) {
      issues.push({ code: "invalid_media", section, media_id: id });
      return undefined;
    }
    const gid = availableFiles[id] ?? asset.shopify_gid;
    const type = typeof gid === "string" ? gid.match(gidPattern)?.[1] : undefined;
    if (type !== fileTypes[asset.type]) {
      pending.set(id, { id, ...asset });
      return undefined;
    }
    return gid;
  }
  function at(id, expected, section) {
    const gid = resolve(id, expected, section);
    if (!gid) return undefined;
    if (!files.includes(gid)) files.push(gid);
    return files.indexOf(gid);
  }
  function addGallery(id, section) {
    const gid = resolve(id, undefined, section);
    if (gid && !gallery.includes(gid)) gallery.push(gid);
    return gid;
  }
  return { at, addGallery, files, gallery, pending };
}

function ctaSettings(cta, context, section) {
  if (!cta) return { show_button: false, button_text: "", button_link: "" };
  const paths = {
    open_url: () => safeUrl(cta.url),
    scroll_to_section: () => context.anchors.has(cta.target_section_id) ? "#" + context.anchors.get(cta.target_section_id) : "",
    add_to_cart: () => context.buyAnchor ? "#" + context.buyAnchor : "",
    open_cart: () => "/cart",
    checkout: () => "/checkout",
  };
  const href = paths[cta.action]?.() ?? "";
  if (!href) context.issue("unsupported_cta", section, cta.action);
  return { show_button: Boolean(href), button_text: cta.label, button_link: href, cta_aria_label: cta.aria_label, cta_target: cta.target, cta_visible_on: cta.visible_on };
}

function galleryItems(section, context) {
  const items = section.content.items;
  const cover = items.find((item) => item.id === section.content.featured_item_id);
  if (section.content.featured_item_id && !cover) context.issue("missing_gallery_cover", section.id);
  for (const item of cover ? [cover, ...items.filter((other) => other !== cover)] : items) {
    if (context.pdp.media?.[item.media_id]?.type === "document") {
      context.issue("invalid_gallery_media", section.id, item.media_id);
      continue;
    }
    const gid = context.media.addGallery(item.media_id, section.id);
    const alt = item.alt_override ?? context.pdp.media?.[item.media_id]?.alt;
    if (gid && alt !== undefined) context.galleryAlt[gid.split("/").at(-1)] = alt;
  }
}

function evidenceReady(context, key) {
  return Boolean(key && context.pdp.evidence?.[key]?.status === "verified");
}

function campaignFor(context, id, section) {
  if (!id) return undefined;
  const campaign = context.pdp.campaigns?.[id];
  if (!campaign) context.issue("missing_campaign", section, id);
  return campaign;
}

function deadline(campaign) {
  return campaign?.ends_at ? Date.parse(campaign.ends_at) : undefined;
}

function support(section, context) {
  const c = section.content;
  const stock = c.inventory_notice;
  const manual = stock?.source === "manual" && evidenceReady(context, stock.evidence_id) ? stock.manual_quantity : undefined;
  const mediaId = c.payment_media_id;
  const asset = context.pdp.media?.[mediaId];
  const themeAsset = asset?.source === "theme_asset" && asset.asset_key === "medios-de-pago.webp";
  const payments = (c.payment_method_codes ?? []).filter((code) => {
    const method = context.methods.get(code);
    if (!method) context.issue("missing_payment_method", section.id, code);
    return method?.enabled !== false;
  });
  const styles = section.presentation?.payment_urgency ?? {};
  return {
    payment_intro: escapeHtml(c.payment_intro) || "no",
    payment_image: themeAsset ? undefined : context.media.at(mediaId, "image", section.id),
    payment_asset: themeAsset ? asset.asset_key : undefined,
    payment_methods: payments,
    show_payment: c.show_payment ?? Boolean(mediaId || payments.length),
    show_alert: c.alert?.enabled === true && Boolean(c.alert.body_html) &&
      (!c.alert.evidence_id || evidenceReady(context, c.alert.evidence_id)),
    alert: cleanHtml(c.alert?.body_html),
    stock_type: stock?.enabled === true ? stock.source : "hidden",
    stock_message: escapeHtml(stock?.message_template),
    stock_quantity: manual,
    stock_threshold: stock?.threshold,
    shipping_summary: htmlOf(c.shipping_summary),
    shipping_url: context.policy(c.shipping_policy_id, section.id),
    guarantee_summary: htmlOf(c.guarantee_summary),
    guarantee_url: context.policy(c.guarantee_policy_id, section.id),
    size_guide_label: c.size_guide?.label,
    size_guide_html: cleanHtml(c.size_guide?.body_html),
    size_guide_url: safeUrl(c.size_guide?.url),
    size_guide_image: context.media.at(c.size_guide?.media_id, "image", section.id),
    color_stock: /^#[\da-f]{3,8}$/i.test(styles.color_stock ?? "") ? styles.color_stock : undefined,
    fondo_stock: /^#[\da-f]{3,8}$/i.test(styles.fondo_stock ?? "") ? styles.fondo_stock : undefined,
    color_alerta: /^#[\da-f]{3,8}$/i.test(styles.color_alerta ?? "") ? styles.color_alerta : undefined,
    fondo_alerta: /^#[\da-f]{3,8}$/i.test(styles.fondo_alerta ?? "") ? styles.fondo_alerta : undefined,
    color_texto: /^#[\da-f]{3,8}$/i.test(styles.color_texto ?? "") ? styles.color_texto : undefined,
    ancho_pagos: typeof styles.ancho_pagos === "number" && styles.ancho_pagos > 0 ? styles.ancho_pagos : undefined,
  };
}

function sectionBlocks(context, source, types, section) {
  const defs = context.theme.sections[source].schema.blocks ?? [];
  return types.map(([type, data, id], position) => ({
    id: token(section, type, id ?? position),
    type,
    settings: settings(defs.find((item) => item.type === type)?.settings, {}, {}, data),
  }));
}

function renderer(section, context) {
  const c = section.content;
  const media = (id, expected = "image") => context.media.at(id, expected, section.id);
  const issue = (code, value) => context.issue(code, section.id, value);
  const action = () => {
    const cta = ctaSettings(c.cta, context, section.id);
    return { ...cta, show_button: c.show_button !== false && cta.show_button };
  };
  const shopifySection = filesForType[section.type];
  let values;
  let blocks = [];
  let expires;
  let starts;

  switch (section.type) {
    case "announcement_bar": {
      const campaign = campaignFor(context, c.campaign_id, section.id);
      if (c.campaign_id && campaign?.status !== "active") return;
      const timer = c.counter;
      const firstVisit = timer?.mode === "loop" && timer.reset_at_remaining_minutes === 0 &&
        ["hide", "show_expired"].includes(timer.on_expiry);
      const endsAt = timer?.mode === "fixed_end" ? Date.parse(timer.ends_at) : deadline(campaign);
      if (timer?.mode === "local_midnight" && !endsAt) issue("timer_needs_deadline", timer.time_zone);
      if (timer?.mode === "loop" && !firstVisit && !endsAt) issue("timer_needs_deadline", "loop");
      expires = deadline(campaign) ?? (timer?.mode === "fixed_end" ? endsAt : undefined);
      starts = campaign?.starts_at ? Date.parse(campaign.starts_at) : undefined;
      const cta = ctaSettings(c.cta, context, section.id);
      values = {
        title: escapeHtml(c.title ?? campaign?.headline ?? campaign?.name), subtitle: escapeHtml(c.subtitle ?? campaign?.subtitle),
        show_icon: c.show_icon ?? Boolean(c.icon), icon_image: media(c.icon?.image_id), icon_emoji: escapeHtml(c.icon?.symbol),
        timer_mode: firstVisit ? "first_visit" : timer?.mode !== "hidden" && Number.isFinite(endsAt) ? "fixed_end" : "hidden",
        timer_ends_at: endsAt, timer_hide_at_end: firstVisit && timer.on_expiry === "hide",
        timer_expiry_label: firstVisit ? timer.expiry_label : undefined,
        timer_label: escapeHtml(timer?.label), show_hours: timer?.show_hours ?? true,
        label_hours: escapeHtml(timer?.hours_label ?? "HRS"), label_minutes: escapeHtml(timer?.minutes_label ?? "MIN"),
        label_seconds: escapeHtml(timer?.seconds_label ?? "SEG"), start_minutes: firstVisit ? timer.start_minutes : 0, reset_minutes: 0,
        show_phrase: c.show_phrase ?? Boolean(c.phrase ?? campaign?.tagline), phrase: htmlOf(c.phrase ?? campaign?.tagline),
        show_ribbon: c.show_ribbon !== false, link: cta.button_link,
        show_button: c.show_button !== false && cta.show_button,
        button_text: escapeHtml(c.cta?.label),
      };
      blocks = (c.ribbon ?? []).map((item) => ["item", { text: item.text }, item.id]);
      break;
    }
    case "comparison": {
      const product = c.columns.find((column) => column.role === "product");
      const [first, second] = c.columns.filter((column) => column.role === "alternative");
      if (!product || !first || c.columns.filter((column) => column.role === "product").length !== 1) {
        issue("invalid_comparison_columns"); return;
      }
      values = {
        show_label: c.show_label ?? Boolean(c.label), label: c.label, title: highlighted(c.title), subtitle: c.subtitle,
        product_name: product.title, product_image: media(product.media_id), product_image_url: "",
        badge: product.badge, comp1_name: first.title, comp1_icon: escapeHtml(first.icon?.symbol),
        comp1_image: media(first.media_id ?? first.icon?.image_id), show_comp2: Boolean(second),
        comp2_name: second?.title, comp2_icon: escapeHtml(second?.icon?.symbol), comp2_image: media(second?.media_id ?? second?.icon?.image_id),
        ...action(),
      };
      blocks = c.rows.map((row) => {
        const cell = (column) => row.cells[column?.id] ?? { state: "unknown" };
        const binding = (key, column) => {
          const { state, label } = cell(column);
          return { [key]: state === "yes", [key + "_label"]: label ??
            (state === "partial" ? "Parcial" : !["yes", "no"].includes(state) ? "—" : undefined) };
        };
        return ["row", { text: row.label, detail: row.detail, ...binding("product", product),
          ...binding("comp1", first), ...binding("comp2", second) }, row.id];
      });
      break;
    }
    case "journey":
      values = { show_label: c.show_label ?? Boolean(c.label), label: c.label, title: highlighted(c.title),
        intro: c.intro, closing: htmlOf(c.closing), ...action() };
      blocks = c.cards.map((card) => ["card", { image: media(card.media_id), image_url: "", image_position: card.media_position,
        chip: card.label, chip_style: card.badge_style ?? ({ state_a: "pain", state_b: "result" })[card.role] ?? "process",
        title: card.title, text: textOf(card.body) }, card.id]);
      break;
    case "faq":
      values = {
        show_label: c.show_label ?? Boolean(c.label), label: c.label, title_top: c.title_top, title_big: c.title_big,
        title_bottom: c.title_bottom, intro: c.intro, show_stage: c.show_stage !== false && Boolean(c.stage_media_id),
        product_image: media(c.stage_media_id), product_image_url: "", show_chips: c.show_chips ?? Boolean(c.chips?.length),
        chip_1: c.chips?.[0], chip_2: c.chips?.[1], chip_3: c.chips?.[2], hint: c.hint,
        first_open: c.first_open ?? true, one_at_a_time: c.one_at_a_time ?? true, ...action(),
      };
      blocks = c.items.map((item) => ["question", { dog_image: media(item.icon_media_id), dog_image_url: "",
        title: item.question, answer: item.answer_html }, item.id]);
      break;
    case "community":
      values = { show_label: c.show_label ?? Boolean(c.label), label: c.label, title: highlighted(c.title),
        description: c.description, ...action() };
      blocks = c.photos.map((item) => ["photo", { image: media(item.media_id), image_url: "", title: item.caption,
        alt: item.alt_override ?? context.pdp.media?.[item.media_id]?.alt }, item.id]);
      break;
    case "offer_ticker": {
      const campaign = campaignFor(context, c.campaign_id, section.id);
      if (c.campaign_id && campaign?.status !== "active") return;
      expires = deadline(campaign);
      starts = campaign?.starts_at ? Date.parse(campaign.starts_at) : undefined;
      values = { timer_ends_at: c.counter?.mode === "fixed_end" ? Date.parse(c.counter.ends_at) : undefined,
        timer_label: c.counter?.label };
      blocks = c.items.map((item) => ["item", { emoji: escapeHtml(item.icon?.symbol), text: item.text,
        highlight: item.highlighted === true }, item.id]);
      break;
    }
    case "guarantee": {
      const warranty = context.pdp.guarantee;
      if (!warranty) { issue("missing_guarantee"); return; }
      const url = context.policy(c.policy_id ?? warranty.policy_id, section.id);
      const checks = c.checkpoints ?? warranty.checkpoints ?? [];
      values = {
        show_shield: c.show_shield, label: c.label ?? warranty.label, big_number: warranty.days == null ? "" : String(warranty.days),
        big_word: c.unit_label ?? (warranty.days == null ? "" : "DÍAS"),
        subtitle: c.subtitle ?? warranty.subtitle, text: warranty.body_html ?? warranty.conditions_html,
        show_link: c.show_link !== false && Boolean(url), link_text: c.policy_link_label ?? "Ver condiciones", link_url: url,
        show_checks: c.show_checks ?? Boolean(checks.length), check_1: checks[0], check_2: checks[1], check_3: checks[2],
        show_photos: c.show_photos ?? Boolean(c.photo_ids?.length), ...action(),
      };
      blocks = (c.photo_ids ?? []).map((id, index) => ["photo", { image: media(id), image_url: "" }, index]);
      break;
    }
    case "testimonials_video":
      if (!c.items.length) return;
      values = { title: highlighted(c.heading), verified_label: c.verified_label ?? "Verificado",
        section_label: c.label, claim: evidenceReady(context, c.claim_evidence_id) ? c.claim : "",
        autoplay_muted: c.autoplay_muted === true, loop_media: c.loop_media === true, show_video_controls: c.show_video_controls !== false };
      blocks = c.items.map((item) => {
        const review = context.pdp.reviews?.[item.review_id];
        const image = context.pdp.media?.[item.media_id]?.type === "image";
        return ["video", {
          video: image ? undefined : media(item.media_id, "video"), video_url: "",
          poster: media(image ? item.media_id : item.poster_id),
          rating: item.rating ?? review?.rating,
          verified: Boolean((item.verified_purchase ?? review?.verified_purchase) && evidenceReady(context, item.evidence_id ?? review?.evidence_id)),
          name: item.name ?? review?.author, text: item.quote ?? textOf({ html: review?.body_html }),
        }, item.id];
      });
      break;
    case "animated_separator":
      values = { text: c.text, ...(c.show_arrow === undefined ? {} : { show_arrow: c.show_arrow }) };
      break;
    case "static_divider":
      values = {};
      break;
    case "written_reviews": {
      const reviews = c.review_ids.map((id) => {
        const review = context.pdp.reviews?.[id];
        if (!review) issue("missing_review", id);
        return review;
      }).filter((review) => review?.status === "published");
      if (!reviews.length && !c.empty_state) return;
      values = { title: htmlOf(c.heading), df_intro: htmlOf(c.intro) || cleanHtml(c.empty_state), display_id: false,
        button_label: c.cta?.label, button_link: ctaSettings(c.cta, context, section.id).button_link, atc_button_label: "" };
      blocks = reviews.map((item) => {
        const imageId = item.avatar_id ?? item.media_ids?.[0];
        const author = [item.author, item.location].filter(Boolean).join(" · ");
        const rating = item.rating != null && c.show_rating !== false ? "<p>" + item.rating + "/5</p>" : "";
        return ["column", { image: media(imageId), title: item.title, text:
          rating + cleanHtml(item.body_html) + (author ? "<p>" + escapeHtml(author) + "</p>" : ""),
          link_label: item.link_label, link: safeUrl(item.link) }, item.id];
      });
      break;
    }
    default:
      return;
  }

  const schema = context.theme.sections[shopifySection].schema;
  if (blocks.length > (schema.max_blocks ?? 50)) issue("section_block_limit", schema.max_blocks ?? 50);
  const presentation = section.presentation?.[sectionPresentation[section.type] ?? "theme"];
  const colors = { ...context.sectionColors[section.type] };
  if (section.type === "animated_separator") {
    const { base, layer, detail, label, labelText } = context.palette.waves[section.id === context.secondaryWavesId ? "secondary" : "primary"];
    Object.assign(colors, { band_color: base, band_color_2: layer, paw_color: detail, pill_bg: label, pill_text: labelText });
  } else if (section.type === "offer_ticker") {
    const { brand, secondary, ribbons } = context.palette;
    const singleRibbon = presentation?.show_back === false;
    const pair = layeredAccent(singleRibbon ? brand : ribbons.front, presentation?.front_bg, presentation?.back_bg,
      singleRibbon ? secondary : ribbons.back);
    Object.assign(colors, { front_bg: pair.front, front_text: pair.frontText, back_bg: pair.back, back_text: pair.backText });
  }
  const palette = Object.fromEntries(schema.settings.filter(({ type, id }) => type === "color" && Object.hasOwn(colors, id))
    .map(({ id }) => [id, colors[id]]));
  return { id: context.anchors.get(section.id), type: section.type, starts, expires,
    settings: settings(schema.settings, palette, presentation, values),
    blocks: sectionBlocks(context, shopifySection, blocks, section.id) };
}

function nativeBlock(section, kind, context, properties, style) {
  const main = context.theme.sections["main-product"].schema;
  const prototype = Object.values(context.theme.product.sections.main.blocks).find((item) => item.type === kind)?.settings;
  return {
    id: token(section.id, kind, style ?? ""),
    type: kind,
    settings: settings(main.blocks.find((item) => item.type === kind)?.settings,
      prototype, section.presentation?.[style ?? "theme"], properties),
  };
}

function nativeProductBlocks(section, context) {
  const c = section.content;
  const media = (id) => context.media.at(id, "image", section.id);
  const setting = (kind, properties, style) => nativeBlock(section, kind, context, properties, style);
  const block = (kind, data) => ({ id: token(section.id, kind), type: kind, settings: data });
  switch (section.type) {
    case "gallery":
      galleryItems(section, context);
      return [];
    case "identity":
      return [
        setting("title", { df_title: c.title_override ?? context.product.title }, "main_product_title"),
        ...(c.benefit_line ? [block("df_description", { html: "<p>" + escapeHtml(c.benefit_line) + "</p>" })] : []),
        ...(c.rating_summary ? [setting("rating_stars", {
          rating: c.rating_summary.value * 5 / c.rating_summary.scale,
          label: htmlOf(c.rating_summary.label) || [
            new Intl.NumberFormat("es-CL").format(c.rating_summary.value) + " / " + c.rating_summary.scale,
            c.rating_summary.count == null ? "" : "(" + c.rating_summary.count + ")",
          ].filter(Boolean).join(" "),
          scroll_id: context.anchors.has(c.rating_target_section_id) ? "#" + context.anchors.get(c.rating_target_section_id) : undefined,
        }, "main_product_rating_stars")] : []),
      ];
    case "benefits": {
      const html = c.items.length ? c.items.map(({ icon, text }) =>
        "<p>" + escapeHtml([icon?.symbol, text].filter(Boolean).join(" ")) + "</p>").join("") : cleanHtml(c.source_html);
      if (!c.items.length && !html.trim()) return [];
      return [setting("emoji_benefits", {
        benefits: html,
        df_items: c.items.map(({ text, icon }) => ({ text, symbol: icon?.symbol, image: media(icon?.image_id), icon_label: icon?.label })),
      })];
    }
    case "pricing_packs": {
      const packs = (c.pack_ids ?? []).flatMap((id) => {
        const pack = context.pdp.packs?.[id];
        if (!pack) context.issue("missing_pack", section.id, id);
        return pack?.available ? [pack] : [];
      });
      const base = context.product.price ?? context.pdp.variants?.find((item) => item.id === context.pdp.default_variant_id)?.price;
      const badge = textOf(c.native_badge).trim();
      const badgeMode = section.presentation?.main_product_price?.displayed_badge ?? (badge ? "custom" : "sale");
      const badgeIcons = (c.badge_icons ?? []).map((icon, index) =>
        icon.symbol || icon.image_id ? "[icon_" + (index + 1) + "]" : "").filter(Boolean);
      const badgeText = badgeIcons.length && !/\[icon_[12]\]/.test(badge) ? [...badgeIcons, badge].join(" ") : badge;
      const mapped = [
        setting("price", {
          displayed_badge: badgeMode === "custom" && !badge ? "none" : badgeMode,
          df_show_compare_at_price: c.show_compare_at_price,
          custom_badge_text: escapeHtml(badgeText), icon_1: c.badge_icons?.[0]?.symbol && escapeHtml(c.badge_icons[0].symbol),
          filled_icon_1: c.badge_icons?.[0]?.filled, custom_icon_1: media(c.badge_icons?.[0]?.image_id),
          icon_2: c.badge_icons?.[1]?.symbol && escapeHtml(c.badge_icons[1].symbol), filled_icon_2: c.badge_icons?.[1]?.filled,
          custom_icon_2: media(c.badge_icons?.[1]?.image_id),
        }, "main_product_price"),
        setting("variant_picker", {}, "main_product_variant_picker"),
      ];
      if (c.show_price === false) mapped.shift();
      const allSimple = base != null && packs.every((pack) =>
        pack.paid_units === pack.received_units && !pack.gifts?.length && Math.abs(pack.price - base * pack.paid_units) < 0.005);
      const provider = c.provider ?? (packs.length > 1 ? "easysell" : undefined);
      const easySellPacks = provider === "easysell" && packs.every((pack) =>
        pack.paid_units === pack.received_units && !pack.gifts?.length) &&
        new Set(packs.map((pack) => pack.paid_units)).size === packs.length;
      if (c.provider === "shopify_native" && packs.length > 1 && packs.length <= 4 && allSimple) {
        const fields = { headline: escapeHtml(c.heading), enable_quantity_discounts: true,
          ...Object.fromEntries([1, 2, 3, 4].map((i) => ["option_" + i + "_quantity", 0])) };
        for (const [i, pack] of packs.entries()) {
          const path = "option_" + (i + 1) + "_";
          Object.assign(fields, {
            [path + "quantity"]: pack.paid_units, [path + "label"]: escapeHtml(pack.title),
            [path + "badge"]: escapeHtml(pack.badge), [path + "benefit"]: escapeHtml(pack.savings_label),
            [path + "caption"]: escapeHtml(pack.caption ?? pack.subtitle),
            [path + "image"]: media(pack.media_id), [path + "percentage_off_text"]: "0",
            [path + "fixed_amount_off"]: "0",
          });
          if (pack.id === c.default_pack_id) fields.preselected = "option_" + (i + 1);
        }
        mapped.push(setting("quantity_selector", fields, "main_product_quantity_selector"));
      } else if (packs.length > 1 && !easySellPacks) {
        context.issue("shopify_pack_provider_required", section.id, c.provider ?? "unknown");
      }
      if (easySellPacks || (c.provider === "shopify_native" && allSimple)) {
        context.purchasePacks = {
          provider, currency: context.product.currency, show_compare_at: c.show_compare_at_price !== false,
          default_id: c.default_pack_id,
          offers: packs.map((pack) => ({
            id: pack.id, units: pack.paid_units, title: pack.title,
            price: Math.round(pack.price * 100),
            compare_at: pack.compare_at_price ? Math.round(pack.compare_at_price * 100) : null,
          })),
        };
      }
      context.packProvider = { type: provider, configuration_id: c.provider_config_id,
        default_pack_id: c.default_pack_id, packs };
      return mapped;
    }
    case "purchase_trust": {
      // EasySell mounts its quantity picker immediately above the native submit button.
      // A link to those packs must still leave a working purchase action in the form.
      const pointsToPacks = c.cta.action === "scroll_to_section" && context.pdp.sections.some(
        (target) => target.enabled && target.type === "pricing_packs" && target.id === c.cta.target_section_id,
      );
      if (!pointsToPacks && !["add_to_cart", "checkout"].includes(c.cta.action)) {
        context.issue("unsupported_native_purchase_cta", section.id, c.cta.action);
      }
      const presentation = section.presentation?.main_product_buy_buttons;
      const usesPalette = presentation?.enable_custom_color === undefined && !presentation?.custom_color;
      return [setting("buy_buttons", {
        df_label: pointsToPacks ? "Agregar al carrito" : c.cta.label, df_sold_out: c.button_states?.sold_out, df_unavailable: c.button_states?.unavailable,
        df_button_color: usesPalette ? context.palette.button : undefined,
        df_button_text: usesPalette ? context.palette.onButton : undefined,
        skip_cart: c.cta.action === "checkout",
        prefix_icon: media(c.prefix_icon?.image_id), suffix_icon: media(c.suffix_icon?.image_id),
        enable_secondary_btn: Boolean(c.secondary_cta?.label && c.secondary_cta.action === "add_to_cart"),
        secondary_btn_label: c.secondary_cta?.label, secondary_btn_prefix_icon: media(c.secondary_prefix_icon?.image_id),
        secondary_btn_suffix_icon: media(c.secondary_suffix_icon?.image_id),
      }, "main_product_buy_buttons"),
      block("df_support", support(section, context))];
    }
    case "sticky_purchase": {
      if (!["add_to_cart", "scroll_to_section"].includes(c.cta.action)) context.issue("unsupported_sticky_cta", section.id, c.cta.action);
      const presentation = section.presentation?.theme;
      const usesPalette = presentation?.enable_custom_btn_color === undefined && !presentation?.custom_btn_color;
      return c.trigger === "hidden" ? [] : [setting("sticky_atc", {
        button_label: escapeHtml(c.cta.label), function: c.cta.action === "add_to_cart" ? "add_to_cart" :
          "scroll_#" + (context.anchors.get(c.cta.target_section_id) ?? context.buyAnchor ?? "ProductInfo-id"),
        df_button_color: usesPalette ? context.palette.button : undefined,
        df_button_text: usesPalette ? context.palette.onButton : undefined,
        display_when: c.trigger === "always" ? "always" : "after_scroll", stars_label: htmlOf(c.rating_label),
        df_thumbnail: media(c.thumbnail_id), df_scroll_threshold: c.scroll_threshold_px,
        ...Object.fromEntries(["desktop", "mobile"].flatMap((view) => {
          const data = section.presentation?.[view];
          if (!data) return [];
          const keys = { show_thumbnail: "show_image", show_title: "show_title", show_price: "show_price",
            show_rating: "rating_stars", show_badge: "show_sale_badge", show_variant_picker: "variant_picker",
            full_width_button: "full_button_width", show_price_in_button: "show_price_in_button", transparent_background: "transparent_bg" };
          return Object.keys(keys).filter((key) => data[key] !== undefined).map((key) => [view + "_" + keys[key], data[key]]);
        })),
      })];
    }
    case "description":
      return [block("df_description", { heading: c.heading, html: cleanHtml(c.body_html_override ?? context.product.description_html) ||
        (context.product.description ? "<p>" + escapeHtml(context.product.description) + "</p>" : ""), native_fallback: true })];
    case "accordion_note":
      return [setting("collapsible_tab", {
        heading: c.heading, content: cleanHtml(c.body_html), df_page_handle: c.page_handle,
        icon: c.icon?.symbol, filled_icon: c.icon?.filled, custom_icon: media(c.icon?.image_id), open: c.initially_open,
      })];
    case "shipping_timeline": {
      const delivery = context.pdp.delivery;
      if (c.show_estimates === false || !delivery?.milestones?.length) return [];
      const data = { date_format: delivery.date_format, days_labels: delivery.weekday_labels?.join(","),
        months_labels: delivery.month_labels?.join(",") };
      if (delivery.milestones.length > 4) context.issue("theme_shipping_milestone_limit", section.id, 4);
      for (const [i, item] of delivery.milestones.slice(0, 4).entries()) {
        const n = i + 1;
        Object.assign(data, { ["icon_" + n]: item.icon?.symbol, ["filled_icon_" + n]: item.icon?.filled,
          ["icon_" + n + "_image"]: media(item.icon?.image_id), ["top_text_" + n]: htmlOf(item.title),
          ["bottom_text_" + n]: htmlOf(item.detail), ["min_days_" + n]: item.min_days, ["max_days_" + n]: item.max_days });
      }
      return [setting("shipping_checkpoints", data)];
    }
    case "inline_notice": {
      const campaign = campaignFor(context, c.campaign_id, section.id);
      return c.campaign_id && campaign?.status !== "active" ? [] :
        [{ ...setting("urgency", { urgency: escapeHtml(textOf(c.message) || campaign?.headline || campaign?.name) }),
          expires: deadline(campaign), starts: campaign?.starts_at ? Date.parse(campaign.starts_at) : undefined }];
    }
    default: {
      const entry = renderer(section, context);
      return entry ? [{ ...block("df_entry", {}), entry }] : [];
    }
  }
}

function footer(section, context) {
  const convert = (item) => ({ title: item.label,
    url: item.policy_id ? context.policy(item.policy_id, section.id) : safeUrl(item.url),
    links: (item.children ?? []).map(convert) });
  const c = section.content;
  const store = context.pdp.storefront ?? {};
  const blocks = [];
  if (store.footer_logo_id ?? store.logo_id) blocks.push(["image", {
    image: context.media.at(store.footer_logo_id ?? store.logo_id, "image", section.id), url: safeUrl(store.logo_link) }]);
  if (c.about_heading || store.brand_summary || store.contact_email) blocks.push(["text", {
    heading: c.about_heading, subtext: htmlOf(store.brand_summary) +
      (store.contact_email ? "<p>" + escapeHtml(store.contact_email) + "</p>" : "") }]);
  if (c.menu_handle || c.policy_ids?.length || store.footer_navigation?.length) {
    const links = store.footer_navigation ?? (c.policy_ids ?? []).flatMap((id) => {
      const policy = store.policies?.[id];
      return policy ? [{ label: policy.label, policy_id: id }] : [];
    });
    blocks.push(["link_list", { heading: c.navigation_heading, df_menu_handle: c.menu_handle,
      df_links: links.map(convert) }]);
  }
  if (store.social_links?.length) blocks.push(["link_list", { heading: "Redes sociales", df_links: store.social_links.map(convert) }]);
  if (store.newsletter) blocks.push(["email_signup", { heading: store.newsletter.heading,
    subtext: htmlOf(store.newsletter.body) + cleanHtml(store.newsletter.consent_html),
    button_label: store.newsletter.button_label, df_input_placeholder: store.newsletter.placeholder }]);
  const settingsDef = context.theme.sections.footer.schema.settings;
  const defaults = Object.values(context.theme.footer.sections).find(({ type }) => type === "footer")?.settings;
  const footerSettings = settings(settingsDef, defaults, section.presentation?.theme, {
    branding_text: store.footer_branding, enabled_payment_types: c.payment_method_codes?.join(","),
  });
  const footerBlocks = sectionBlocks(context, "footer", blocks, section.id).map((block) => {
    const definition = context.theme.sections.footer.schema.blocks.find((item) => item.type === block.type);
    return { ...block, settings: settings(definition.settings, {}, section.presentation?.footer_blocks?.[block.type], block.settings) };
  });
  return { id: context.anchors.get(section.id), enabled: section.enabled, settings: footerSettings, blocks: footerBlocks };
}

function header(section, context) {
  const c = section.content;
  const store = context.pdp.storefront ?? {};
  const defaults = Object.values(context.theme.header.sections).find(({ type }) => type === "header")?.settings;
  const menuItem = (item) => ({ title: item.label, url: item.policy_id ? context.policy(item.policy_id, section.id) : safeUrl(item.url),
    links: (item.children ?? []).map(menuItem) });
  return { id: context.anchors.get(section.id), enabled: section.enabled, settings: settings(
    context.theme.sections.header.schema.settings, defaults, section.presentation?.theme, {
      logo_link: safeUrl(store.logo_link), df_logo: context.media.at(store.logo_id, "image", section.id),
      menu: c.menu_handle ?? (!store.navigation?.length ? defaults?.menu : undefined),
      df_menu: store.navigation?.length ? { links: store.navigation.map(menuItem) } : undefined,
      secondary_menu: c.secondary_menu_handle ?? defaults?.secondary_menu,
    },
  ) };
}

export function buildProductPayload(product, theme, { fileGids = {}, ownerId, checkout } = {}) {
  if (ownerId && ownerId !== product.user_id) throw new Error("El producto no pertenece al usuario indicado.");
  const pdp = product.pdp;
  const tokens = pdp.appearance?.color_tokens;
  const palette = landingPalette(tokens?.brand, tokens?.secondary);
  const issues = [];
  const issue = (code, section, detail) => issues.push({ code, section, detail });
  const media = createMedia(pdp.media ?? {}, fileGids, issues);
  const selected = pdp.sections.filter((section) => section.enabled);
  const anchors = new Map(selected.map((section) => [section.id, token("section", section.id)]));
  if (anchors.size !== selected.length) throw new Error("La ficha tiene IDs de sección duplicados.");
  const buy = selected.find((section) => section.type === "purchase_trust");
  const context = { product, pdp, theme, media, anchors, galleryAlt: {}, buyAnchor: anchors.get(buy?.id), issue,
    palette, sectionColors: sectionColors(palette),
    secondaryWavesId: selected.filter(({ type }) => type === "animated_separator")[1]?.id,
    methods: new Map((pdp.storefront?.payment_methods ?? []).map((method) => [method.code, method])),
    policy: (id, section) => {
      if (!id) return "";
      const url = safeUrl(pdp.storefront?.policies?.[id]?.url);
      if (!url) issue("missing_policy", section, id);
      return url;
    },
  };
  const hero = [];
  const document = { version: 1, accent: palette.brand,
    decorative_icon: normalizeDecorativeIcon(pdp.appearance?.decorative_icon) ?? undefined, header: [], body: [], footer: [] };
  let gallery;
  let hasRecommendations = false;
  for (const section of pdp.sections) {
    if (section.type === "site_header" && !document.navigation) {
      document.navigation = section.enabled ? header(section, context) : { enabled: false };
      continue;
    }
    if (section.type === "site_footer" && !document.store_footer) {
      document.store_footer = section.enabled ? footer(section, context) : { enabled: false };
      continue;
    }
    if (!section.enabled) continue;
    if (section.type === "site_header" || section.type === "site_footer") { issue("theme_singleton", section.id); continue; }
    if (section.type === "app_block") { issue("requires_shopify_app_block", section.id, section.content.provider); continue; }
    if (section.type === "recommendations") {
      if (section.content.strategy === "curated" || section.content.product_ids?.length) {
        issue("requires_shopify_recommendations_handle", section.id);
      } else if (!hasRecommendations) {
        hasRecommendations = true;
        document.body.push({ id: anchors.get(section.id), type: section.type, settings: settings(
          theme.sections["related-products"].schema.settings, {}, section.presentation?.theme,
          { title: htmlOf(section.content.title) },
        ) });
      } else issue("theme_singleton", section.id);
      continue;
    }
    if (section.type === "gallery") {
      if (gallery) { issue("theme_singleton", section.id); continue; }
      gallery = section;
    }
    if (["product_main", "overlay"].includes(section.region)) {
      const blocks = nativeProductBlocks(section, context);
      if (blocks[0]) blocks[0].anchor = anchors.get(section.id);
      hero.push(...blocks);
    } else if (["description", "accordion_note", "shipping_timeline"].includes(section.type)) {
      const blocks = nativeProductBlocks(section, context);
      if (blocks.length) document[section.region].push({ id: anchors.get(section.id), type: section.type, blocks });
    } else {
      const entry = renderer(section, context);
      if (entry) document[section.region].push(entry);
    }
  }
  document.main = {
    settings: settings(theme.sections["main-product"].schema.settings, theme.product.sections.main.settings,
      gallery?.presentation?.theme, { trust_badge: media.at(gallery?.content.trust_badge_media_id, "image", gallery?.id),
        gallery_anchor: anchors.get(gallery?.id) }),
    blocks: hero, gallery_alt: context.galleryAlt, has_ordered_gallery: media.gallery.length > 0,
    summary_colors: { title: palette.ink, text: palette.mutedInk, price: palette.accent,
      badge: palette.secondary, badge_text: readableText(palette.secondary) },
    pack_provider: context.packProvider?.type, purchase_packs: context.purchasePacks,
    checkout_mode: checkout === "easysell_bundle" ? checkout : undefined,
  };
  if (!buy) issue("missing_purchase_block");
  if (!selected.some((section) => section.type === "identity")) issue("missing_identity_block");
  if (media.files.length > 128 || media.gallery.length > 50) issue("shopify_media_limit");
  const metafields = [metafield(keys.document, "json", document)];
  if (media.files.length) metafields.push(metafield(keys.files, "list.file_reference", media.files));
  if (media.gallery.length) metafields.push(metafield(keys.gallery, "list.file_reference", media.gallery));
  const native = {
    product_gid: product.shopify_gid ?? (product.shopify_product_id ? "gid://shopify/Product/" + product.shopify_product_id : undefined),
    title: product.title, description_html: cleanHtml(product.description_html),
    seo: product.seo, template_suffix: "dropflex", gallery: media.gallery,
    currency: product.currency, variants: pdp.variants?.map(({ id, shopify_gid, selected_options, price, compare_at_price }) =>
      ({ id, shopify_gid, selected_options, price, compare_at_price })),
    pack_provider: context.packProvider,
  };
  return {
    ready: !issues.length && media.pending.size === 0,
    document, metafields, native, issues, pending_media: [...media.pending.values()],
    remove_metafields: [keys.files, keys.gallery].filter((key) => !metafields.some((field) => field.key === key))
      .map((key) => ({ namespace, key })),
  };
}

function metafield(key, type, value) {
  return { namespace, key, type, value: JSON.stringify(value) };
}
