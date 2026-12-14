import { decorativeIcons } from "../../products/decorative-icons.mjs";
import { filesForType, parseThemeJson } from "./source.mjs";
import { defaultAccent } from "./palette.mjs";

const doc = "product.metafields.dropflex.shrine_pdp.value";
// Shopify file reference lists are iterable but do not reliably support direct indexing.
// Materialize the list as a Liquid array without changing the published file indexes.
const files = "product.metafields.dropflex.shrine_files.value | reverse | reverse";
const gallery = "product.metafields.dropflex.shrine_gallery.value";
const liquid = (...lines) => "{%- liquid\n" + lines.flat().join("\n") + "\n-%}\n";
const schema = (data) => "\n{% schema %}\n" + JSON.stringify(data) + "\n{% endschema %}\n";
const inlinePrice = "{{ product.selected_or_first_available_variant.price | money }} •";
const packInlinePrice = '<span data-df-shrine-unit-price>' + inlinePrice +
  '</span><span data-df-shrine-inline-total hidden></span>';
const decorativeSections = new Set(["announcement_bar", "animated_separator", "faq", "community", "offer_ticker"]);
const decorativePath = (color) => "{% render 'df-shrine-decorative-icon', name: df_icon" + (color ? ", color: " + color : "") + " %}";
const decorativeSvg = (color) => '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + decorativePath(color) + '</svg>';
const nativeButtonColors = (selector, legacyColor) => {
  const rgb = (value) => ["red", "green", "blue"].map((channel) =>
    "{{ " + value + " | color_extract: '" + channel + "' }}").join(", ");
  return [
    "{% if block.settings.df_button_text != blank %}",
    "  {% assign df_button_color = block.settings.df_button_color | default: block.settings." + legacyColor + " %}",
    "  {% style %}",
    "    " + selector + " {",
    "      --color-button: " + rgb("df_button_color") + ";",
    "      --color-button-text: " + rgb("block.settings.df_button_text") + ";",
    "    }",
    "  {% endstyle %}",
    "{% endif %}",
  ].join("\n");
};

function replaceChecked(source, target, value) {
  if (!source.includes(target)) throw new Error("Cambió el Liquid del mentor. Falta " + target + ".");
  return source.replace(target, value);
}

function replaceDecoration(markup, capture, replacement) {
  const open = "{%- capture " + capture + " -%}";
  const close = "{%- endcapture -%}";
  const start = markup.indexOf(open);
  const end = markup.indexOf(close, start + open.length);
  if (start < 0 || end < 0) throw new Error("Cambió el ícono del mentor en " + capture + ".");
  const fallback = markup.slice(start + open.length, end);
  return markup.slice(0, start) + open + "{%- if df_icon != blank -%}" + replacement +
    "{%- else -%}" + fallback + "{%- endif -%}" + markup.slice(end);
}

function channels(markup) {
  return markup.replace(/\{\{\s*([\w.]+)\.(red|green|blue)\s*\}\}/g,
    (_, input, channel) => "{{ " + input + " | color_extract: '" + channel + "' }}");
}

function bindMedia(markup, fields, aliases, input, flag, prefix) {
  const setup = [];
  const types = new Map(fields.filter((f) => f.type === "image_picker" || f.type === "video").map((f) => [f.id, f.type]));
  for (const [name, type] of types) {
    const pattern = new RegExp("\\b(?:" + aliases.map((a) => a.replaceAll(".", "\\.")).join("|") + ")\\." + name + "\\b", "g");
    if (!pattern.test(markup)) continue;
    const variable = prefix + name;
    markup = markup.replace(pattern, variable);
    setup.push("assign " + variable + " = " + input + "." + name, "if " + flag,
      "  assign df_index = " + variable, "  assign " + variable + " = nil", "  if df_index != nil",
      "    assign " + variable + " = df_files[df_index]");
    if (type === "image_picker") setup.push("    assign " + variable + " = " + variable + ".preview_image | default: " + variable);
    setup.push("  endif", "endif");
  }
  return { markup, setup };
}

function inBlocks(markup, setup) {
  return setup.length ? markup.replace(/(\{%-?\s*for block in df_blocks\b[^%]*-?%\})/g, "$1\n" + liquid(setup)) : markup;
}

function boundedUrgency(markup) {
  markup = markup.replaceAll("#ebu-{{ sid }}", ":where(#ebu-{{ sid }})");
  markup = replaceChecked(markup, 'data-reset="{{ reset_m }}">',
    'data-end="{{ s.timer_ends_at }}" data-product="{{ product.id }}" style="--df-promo-button: {{ s.button_bg | escape }}; --df-promo-button-text: {{ s.button_text_color | escape }}" data-hide-at-end="{{ s.timer_hide_at_end }}" data-expiry-label="{{ s.timer_expiry_label | escape }}">');
  markup = replaceChecked(markup, '<div id="ebu-{{ sid }}" class="ebu"', '<df-shrine-countdown id="ebu-{{ sid }}" class="ebu"');
  markup = replaceChecked(markup, '<span class="ebu-timer" role="timer" aria-live="off">',
    '{% unless s.timer_mode == "hidden" %}<span class="ebu-timer" role="timer" aria-live="off" data-countdown>');
  markup = replaceChecked(markup, '{%- if s.show_button and s.button_text != blank -%}',
    '{% endunless %}{%- if has_link and s.show_button and s.button_text != blank -%}');
  markup = replaceChecked(markup, '{%- if has_link -%}<a class="ebu-top"',
    '{%- if has_link and s.show_button == false -%}<a class="ebu-top"');
  markup = replaceChecked(markup, '{%- if has_link -%}</a>{%- else -%}</div>{%- endif -%}',
    '{%- if has_link and s.show_button == false -%}</a>{%- else -%}</div>{%- endif -%}');
  markup = replaceChecked(markup, '<span class="ebu-btn">{{ s.button_text }}',
    '<a class="ebu-btn" href="{{ s.link | escape }}">{{ s.button_text }}');
  markup = replaceChecked(markup, '{{ block.settings.text }}</span>', '{{ block.settings.text | escape }}</span>');
  const closing = '</svg></i></span>';
  const button = markup.indexOf('<a class="ebu-btn"');
  markup = markup.slice(0, button) + replaceChecked(markup.slice(button), closing, '</svg></i></a>');
  const script = '</div>\n\n<script>';
  if (!markup.includes(script)) throw new Error("Falta el script original de la barra.");
  return markup.slice(0, markup.lastIndexOf(script)) +
    '</df-shrine-countdown>\n<script type="module" src="{{ \'df-shrine-countdown.js\' | asset_url }}"></script>\n';
}

function component(source, type) {
  let markup = source.markup.replaceAll("section.settings", "df_settings")
    .replaceAll("section.blocks", "df_blocks").replaceAll("section.id", "df_id");
  const section = bindMedia(markup, source.schema.settings ?? [], ["s", "df_settings"], "df_settings", "true", "df_s_");
  const block = bindMedia(section.markup, (source.schema.blocks ?? []).flatMap((b) => b.settings ?? []),
    ["b", "block.settings"], "block.settings", "true", "df_b_");
  markup = channels(inBlocks(block.markup, block.setup))
    .replace(/\{\{ (s\.(?:button_link|link|link_url)) \}\}/g, "{{ $1 | escape }}");
  if (type === "announcement_bar") {
    markup = boundedUrgency(markup);
    markup = replaceChecked(markup, "if df_s_icon_image != blank", "if df_s_icon_image");
    markup = replaceDecoration(markup, "ebu_sep", decorativeSvg());
    markup = replaceChecked(markup, "{{ s.icon_emoji }}\n            {%- else -%}",
      "{{ s.icon_emoji }}\n            {%- elsif df_icon != blank -%}" + decorativeSvg("s.subtitle_color") + "{%- else -%}");
  }
  if (type === "animated_separator") {
    markup = replaceChecked(markup, "background: linear-gradient(180deg, {{ s.band_color }}, {{ s.band_color_2 }});",
      "background: {{ s.band_color }};");
    markup = replaceChecked(markup, ".esp-w2 { fill: {{ s.band_color }}; opacity: .45;",
      ".esp-w2 { fill: {{ s.band_color_2 }}; opacity: .6;");
    markup = replaceChecked(markup, ".esp-wave--bottom .esp-w1 { fill: {{ s.band_color_2 }}; animation-direction: reverse; }",
      ".esp-wave--bottom .esp-w1 { animation-direction: reverse; }");
    markup = replaceChecked(markup, ".esp-wave--bottom .esp-w2 { fill: {{ s.band_color_2 }}; animation-direction: normal; }",
      ".esp-wave--bottom .esp-w2 { animation-direction: normal; }");
    const paw = /(<svg class="esp-paw"[^>]*>)(<ellipse[^]*?)(<\/svg>)/;
    const original = paw.exec(markup);
    if (!original) throw new Error("Cambió la huella del separador del mentor.");
    markup = replaceChecked(markup, original[0], original[1] + "{% if df_icon != blank %}" + decorativePath("s.paw_color") +
      "{% else %}" + original[2] + "{% endif %}" + original[3]);
  }
  if (type === "journey") {
    // Anchor each arrow to the next card's top edge, independent of the current card's text.
    markup = replaceChecked(markup, "top: 52%; right: 1%; width: 19%; height: 150px;",
      "display: flex; bottom: 2px; right: -2%; width: 18%; aspect-ratio: 2 / 3;");
    markup = replaceChecked(markup, "right: auto; left: 1%; transform: scaleX(-1);",
      "right: auto; left: -2%; transform: scaleX(-1);");
    markup = replaceChecked(markup, ".prb-list { gap: 0; }", ".prb-list { gap: 0; --prb-overlap: 56px; }");
    markup = replaceChecked(markup, "margin-top: -56px;", "margin-top: calc(-1 * var(--prb-overlap));");
    markup = replaceChecked(markup, "width: 22%; height: 190px; right: 16%; top: 40%;",
      "height: min(190px, calc(100% - 2 * var(--prb-overlap) - 24px)); right: 27%; bottom: calc(var(--prb-overlap) + 6px);");
    markup = replaceChecked(markup, ".prb-arrow { left: 16%; }", ".prb-arrow { left: 27%; }");
    markup = replaceChecked(markup, "C 77 116, 70 128, 62 140", "C 79 116, 76 126, 70 140");
    markup = replaceChecked(markup, "M52 133 L 62 141 L 69 129", "M65 127 L 70 140 L 83 135");
  }
  if (type === "comparison") {
    for (const key of ["product", "comp1", "comp2"]) {
      markup = replaceChecked(markup, "{%- if b." + key + " -%}",
        "{%- if b." + key + "_label != blank -%}{{ b." + key + "_label | escape }}{%- elsif b." + key + " -%}");
    }
  }
  if (type === "faq") {
    markup = replaceChecked(markup, 'data-one="{{ s.one_at_a_time }}"',
      'data-one="{{ s.one_at_a_time }}" data-df-stage="{{ s.show_stage }}"');
    markup = replaceDecoration(markup, "efq_paw", decorativeSvg("'#ffffff'"));
  }
  if (type === "community") {
    markup = replaceDecoration(markup, "ecu_paw", decorativeSvg());
    markup = replaceChecked(markup, "fill: #fff; opacity: .1; animation: ecuFloat", "fill: #fff; color: #fff; opacity: .1; animation: ecuFloat");
    markup = replaceChecked(markup, "height: 18px; fill: {{ s.bg_color_2 }};", "height: 18px; fill: {{ s.bg_color_2 }}; color: {{ s.bg_color_2 }};");
    markup = replaceChecked(markup, '<span class="ecu-dot"></span>',
      '{% if df_icon != blank %}<span class="df-shrine-decoration">' + decorativeSvg("s.highlight_color") +
      '</span>{% else %}<span class="ecu-dot"></span>{% endif %}');
  }
  if (type === "guarantee") {
    markup = replaceChecked(markup, '{%- if s.label != blank -%}<p class="egt-label">{{ s.label | escape }}</p>{%- endif -%}',
      '{%- if s.big_number == blank and s.big_word == blank -%}' +
      '<h2 class="egt-topic">{{ s.label | escape }}</h2>{%- elsif s.label != blank -%}' +
      '<p class="egt-label">{{ s.label | escape }}</p>{%- endif -%}');
    const number = '<h2 class="egt-big"><span class="egt-num" data-to="{{ s.big_number | escape }}">{{ s.big_number | escape }}</span> {{ s.big_word | escape }}</h2>';
    markup = replaceChecked(markup, number, '{% if s.big_number != blank or s.big_word != blank %}' + number + '{% endif %}');
  }
  if (type === "written_reviews") {
    markup = replaceChecked(markup, "{% assign content_index = 0 %}",
      "{% if df_settings.df_intro != blank %}<div class=\"df-shrine-reviews-intro rte\">{{ df_settings.df_intro }}</div>{% endif %}\n{% assign content_index = 0 %}");
    markup = `{% if df_blocks.size > 0 %}${markup}{% elsif df_settings.df_intro != blank %}
      <section class="df-shrine-reviews-empty page-width">
        {% if df_settings.title != blank %}<h2>{{ df_settings.title }}</h2>{% endif %}
        <div class="rte">{{ df_settings.df_intro }}</div>
      </section>
    {% endif %}`;
  }
  if (type === "offer_ticker") {
    markup = replaceDecoration(markup, "etk_sep", '<span class="etk-sep" aria-hidden="true">' + decorativeSvg() + '</span>');
    markup = replaceChecked(markup, "{%- endcapture -%}\n\n<section id=\"etk-", [
      "{%- if s.timer_ends_at != blank -%}",
      "  <span class=\"etk-item\"><span class=\"etk-txt\" data-df-countdown>{{ s.timer_label | escape }}</span></span>{{ etk_sep }}",
      "{%- endif -%}",
      "{%- endcapture -%}\n\n<section id=\"etk-",
    ].join("\n"));
    markup += [
      "{% if s.timer_ends_at != blank %}<script>",
      "(() => {",
      "  const root = document.getElementById('etk-{{ sid }}');",
      "  const remaining = root?.querySelectorAll('[data-df-countdown]');",
      "  if (!remaining?.length) return;",
      "  const end = {{ s.timer_ends_at | json }};",
      "  const label = {{ s.timer_label | json | replace: '<', '\\u003c' }} || '';",
      "  const render = () => {",
      "    const seconds = Math.max(0, Math.ceil((end - Date.now()) / 1000));",
      "    const values = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];",
      "    const text = values.map(value => String(value).padStart(2, '0')).join(':');",
      "    for (const item of remaining) item.textContent = seconds ? (label + ' ' + text).trim() : '';",
      "    return seconds > 0 && root.isConnected;",
      "  };",
      "  if (render()) { const timer = setInterval(() => { if (!render()) clearInterval(timer); }, 1000); }",
      "})();",
      "</script>{% endif %}",
    ].join("\n");
    markup = `{% if df_settings.show_back == false and df_settings.timer_ends_at == blank %}
      {% if df_blocks.size > 0 %}
        <div class="df-shrine-offer" style="--df-shrine-offer-bg: {{ df_settings.front_bg | escape }}; --df-shrine-offer-text: {{ df_settings.front_text | escape }}"><ul class="page-width" role="list">
          {% for block in df_blocks %}<li{% if block.settings.highlight %} class="df-shrine-offer__highlight"{% endif %}>
            {% if df_icon != blank %}<span class="df-shrine-decoration">${decorativeSvg()}</span>{% endif %}{{ block.settings.text | escape }}</li>{% endfor %}
        </ul></div>
      {% endif %}
    {% else %}${markup}{% endif %}`;
  }
  const decoration = decorativeSections.has(type) ? ["assign df_icon = " + doc + ".decorative_icon"] : [];
  if (type === "offer_ticker" || type === "animated_separator") {
    decoration.push("if settings.df_christmas and df_icon == blank", "  assign df_icon = 'gift'", "endif");
  }
  return liquid(section.setup, decoration) + markup;
}

function replaceProductMedia(source) {
  return source.replace(/(?<![\w.])product\.media\b/g, "df_gallery");
}

function gallerySnippet(source, name) {
  const result = bindMedia(replaceProductMedia(source.replaceAll("section.settings", "df_settings")),
    [{ id: "trust_badge", type: "image_picker" }], ["df_settings"], "df_settings", "df_main", "df_s_");
  let markup = result.markup;
  if (name === "product-thumbnail") {
    markup = markup.replaceAll("media.preview_image.alt", "df_alt").replaceAll("media.alt", "df_alt");
  }
  return liquid("assign df_main = " + doc + ".main", "assign df_settings = df_main.settings | default: section.settings",
    "assign df_gallery = product.media", "if df_main.has_ordered_gallery",
    "  assign df_gallery = " + gallery + " | default: product.media", "endif", "assign df_files = " + files,
    ...(name === "product-thumbnail" ? ["assign df_media_key = media.id | append: ''",
      "assign df_alt = df_main.gallery_alt[df_media_key] | default: media.alt"] : []), result.setup) + markup;
}

function nativeSnippet(source, fields, kind) {
  const result = bindMedia(source, fields, ["block.settings"], "block.settings", "df_virtual", "df_b_");
  let markup = channels(result.markup);
  const additional = [];
  if (kind === "price") {
    markup = replaceChecked(markup, "assign compare_at_price = target.compare_at_price",
      "assign compare_at_price = target.compare_at_price\n  if block.settings.df_show_compare_at_price == false\n    assign compare_at_price = 0\n  endif");
    markup = replaceChecked(markup, "{%- if price_class %}",
      "{%- if main_price %} df-shrine-summary-price{% endif -%}{%- if price_class %}");
    markup = replaceChecked(markup, "{% assign percentage_saved = compare_at_price",
      "{% if compare_at_price > price %}{% assign percentage_saved = compare_at_price");
    markup = replaceChecked(markup, "{% if main_price != true or block.settings.displayed_badge == 'sale' %}", [
      "{% endif %}",
      "{% if main_price %}",
      '  {% capture percentage_saved %}<span data-df-shrine-discount-value="percentage" data-unit-value="{{ percentage_saved | escape }}">{{ percentage_saved }}</span>{% endcapture %}',
      '  {% capture money_saved %}<span data-df-shrine-discount-value="amount" data-unit-value="{{ money_saved | strip | escape }}">{{ money_saved }}</span>{% endcapture %}',
      "{% endif %}",
      "{% if main_price != true or block.settings.displayed_badge == 'sale' %}",
    ].join("\n"));
    for (const number of [1, 2]) {
      const icon = "df_b_custom_icon_" + number;
      markup = markup.replace("if " + icon + " != blank", "if " + icon + " and " + icon + " != blank")
        .replace('alt="{{ ' + icon + '.alt }}"', 'alt=""');
    }
  }
  if (kind === "buy-buttons") {
    markup = replaceChecked(markup, '<div class="product-form__buttons',
      nativeButtonColors("#ProductSubmitButton-{{ section_id }}", "custom_color") +
      `\n{% if df_landing %}<div data-df-shrine-easysell{% if df_button_color != blank %} data-df-shrine-colored style="--df-shrine-cod-bg: {{ df_button_color | escape }}; --df-shrine-cod-text: {{ block.settings.df_button_text | escape }}"{% endif %}><span id="es-form-hook"></span></div>{% endif %}\n        <div class="product-form__buttons`);
    markup = markup
      .replace("{%- if block.settings.enable_secondary_btn != blank -%}", "{%- if block.settings.enable_secondary_btn != blank and df_landing == false -%}")
      .replace("{%- if block.settings.show_dynamic_checkout -%}", "{%- if block.settings.show_dynamic_checkout and df_landing == false -%}")
      .replaceAll(inlinePrice, packInlinePrice)
      .replaceAll('<div class="product-form__buttons', '<div {% if df_bundle %}hidden inert data-df-shrine-bundle-native{% endif %} class="product-form__buttons')
      .replace('if product.selected_or_first_available_variant.available == false or quantity_rule_soldout', 'if df_bundle or product.selected_or_first_available_variant.available == false or quantity_rule_soldout');
    additional.push("assign df_landing = false", "if request.page_type == 'product' and template.suffix == 'dropflex'",
      "  assign df_landing = true", "endif",
      "assign df_bundle = false", "if df_landing and " + doc + ".main.checkout_mode == 'easysell_bundle'",
      "  assign df_bundle = true", "endif");
    for (const [key, name] of [["add_to_cart","label"],["sold_out","sold_out"],["unavailable","unavailable"]]) {
      additional.push("assign df_" + key + " = 'products.product." + key + "' | t");
      markup = markup.replaceAll("{{ 'products.product." + key + "' | t }}",
        "{{ block.settings.df_" + name + " | default: df_" + key + " | escape }}");
    }
  }
  return liquid("assign df_files = " + files, additional, result.setup) + markup;
}

const nativeSnippets = {
  "buy-buttons": "buy_buttons", "rating-stars-block": "rating_stars", "product-variant-picker": "variant_picker",
  "quantity-breaks": "quantity_selector", "shipping-checkpoints": "shipping_checkpoints", "price": "price",
};
const gallerySnippets = ["product-media-gallery", "product-media-modal", "product-thumbnail"];
export const themeLayoutPath = "layout/theme.liquid";
export const themeSchemaPath = "config/settings_schema.json";
export const themeSettingsPath = "config/settings_data.json";
export const themeTemplatePath = "templates/product.dropflex.json";

export function withChristmasSetting(source) {
  const groups = parseThemeJson(source);
  const setting = {
    type: "checkbox", id: "df_christmas", label: "Modo Navidad", default: false,
    info: "Agrega lazos, adornos y nieve a todas las fichas que usan la plantilla dropflex.",
  };
  const existing = groups.flatMap(group => group.settings ?? []).find(item => item.id === setting.id);
  if (existing) {
    if (existing.type !== setting.type) throw new Error("El ajuste df_christmas ya existe con otro tipo.");
    Object.assign(existing, setting);
  } else {
    const group = groups.find(item => item.name === "DropFlex" && Array.isArray(item.settings));
    if (group) group.settings.push(setting);
    else groups.push({ name: "DropFlex", settings: [setting] });
  }
  return JSON.stringify(groups, null, 2);
}

export function repairShrineLiquid(read) {
  return Object.fromEntries([
    ["sections/main-product.liquid", /, section(?=\s*-?%\})/g, ", section: section"],
    ["snippets/product-media-gallery.liquid", /,\s+section(?=\s*-?%\})/g, (match) => match + ": section"],
    ["snippets/card-product.liquid", /\bassign\s+=\s+custom_name_identifier\s*=/g, "assign custom_name_identifier ="],
  ].map(([name, pattern, replacement]) => [name, read(name).replace(pattern, replacement)]));
}

function mainSection(theme, output) {
  const { markup, schema: definition } = theme.sections["main-product"];
  let body = replaceProductMedia(markup.replaceAll("section.settings", "df_settings").replaceAll("section.blocks", "df_blocks"));
  body = replaceChecked(body, '<div class="product product--', [
    '<div {% if df_document.main.summary_colors != blank %}',
    'style="--df-summary-title: {{ df_document.main.summary_colors.title | escape }};',
    '--df-summary-text: {{ df_document.main.summary_colors.text | escape }};',
    '--df-summary-price: {{ df_document.main.summary_colors.price | escape }};',
    '--df-summary-badge: {{ df_document.main.summary_colors.badge | escape }};',
    '--df-summary-badge-text: {{ df_document.main.summary_colors.badge_text | escape }}"{% endif %}',
    'class="product df-shrine-main product--',
  ].join(" "));
  const buyButtons = /({%-\s*when 'buy_buttons'\s*-?%})/;
  if (!buyButtons.test(body)) throw new Error("Falta el bloque de compra del tema.");
  body = body.replace(buyButtons, "$1\n" +
    "{% if df_purchase_rendered %}{% continue %}{% endif %}{% assign df_purchase_rendered = true %}" +
    "{% render 'df-shrine-purchase', product: product, document: df_document, form_id: product_form_id, section_id: section.id %}")
    .replaceAll(inlinePrice, packInlinePrice);
  for (const name of gallerySnippets) {
    output["snippets/df-shrine-" + name + ".liquid"] = gallerySnippet(theme.read("snippets/" + name + ".liquid"), name)
      .replaceAll("render 'product-thumbnail'", "render 'df-shrine-product-thumbnail'");
    body = body.replaceAll("render '" + name + "'", "render 'df-shrine-" + name + "'");
  }
  for (const [name, type] of Object.entries(nativeSnippets)) {
    output["snippets/df-shrine-" + name + ".liquid"] = nativeSnippet(theme.read("snippets/" + name + ".liquid"),
      definition.blocks.find((b) => b.type === type)?.settings ?? [], name);
    body = body.replaceAll("render '" + name + "',", "render 'df-shrine-" + name + "', df_virtual: df_virtual,");
  }
  body = body.replace(/(\{%-?\s*for block in df_blocks\s*-?%\})/g, "$1\n" + liquid(
    "if block.expires != blank and block.expires <= df_now", "  continue", "endif",
    "if block.starts != blank and block.starts > df_now", "  continue", "endif",
  ) + "{% if block.anchor != blank %}<span id=\"{{ block.anchor | escape }}\"></span>{% endif %}");
  body = replaceChecked(body, "{%- case block.type -%}", "{%- case block.type -%}\n" +
    "{%- when 'df_entry' -%}{% render 'df-shrine-entry', entry: block.entry, product: product %}\n" +
    "{%- when 'df_support' -%}{% render 'df-shrine-support', block: block, product: product %}\n" +
    "{%- when 'df_description' -%}{% render 'df-shrine-description', block: block, product: product %}");
  body = body.replace(/(\{%- when 'title' -%\}[\s\S]+?)(?=\{% when 'rating_stars' %\})/, (title) =>
    title.replaceAll("{{ product.title }}", "{{ block.settings.df_title | default: product.title | escape }}"));
  const benefits = /(\{% when 'emoji_benefits' %\})[\s\S]+?(?=\{% when 'quantity_gifts' %\})/;
  if (!benefits.test(body)) throw new Error("Falta el bloque de beneficios del tema.");
  body = body.replace(benefits, "$1\n" +
    "{% render 'df-shrine-benefits', block: block, df_files: df_files %}\n");
  body = replaceChecked(body, '<div class="grid__item product__media-wrapper',
    "{% if df_settings.gallery_anchor != blank %}<span id=\"{{ df_settings.gallery_anchor | escape }}\"></span>{% endif %}\n" +
    '<div class="grid__item product__media-wrapper');
  const accordion = /\{%-?\s*when 'collapsible_tab'\s*-?%\}([\s\S]*?)(?=\{%-?\s*when '[\w-]+'\s*-?%\})/.exec(body);
  if (!accordion) throw new Error("Falta el acordeón del tema.");
  const combo = bindMedia(accordion[1].replaceAll("block.settings.page.", "df_page."),
    definition.blocks.find((b) => b.type === "collapsible_tab").settings, ["block.settings"], "block.settings", "df_virtual", "df_b_");
  output["snippets/df-shrine-accordion.liquid"] = liquid("assign df_files = " + files, "assign df_page = block.settings.page",
    "if block.settings.df_page_handle != blank", "  assign df_page = pages[block.settings.df_page_handle]", "endif", combo.setup) + combo.markup;
  body = body.replace(accordion[1], "{% render 'df-shrine-accordion', block: block, product: product, df_virtual: df_virtual %}\n");
  body = replaceChecked(body, "{%- when 'sticky_atc' -%}", "{%- when 'sticky_atc' -%}\n" + liquid(
    "assign df_sticky_image = product.featured_image", "if block.settings.df_thumbnail != nil",
    "  assign df_sticky_file = df_files[block.settings.df_thumbnail]",
    "  assign df_sticky_image = df_sticky_file.preview_image | default: df_sticky_image", "endif",
  ));
  body = replaceChecked(body, "<sticky-atc ",
    nativeButtonColors("#sticky-atc-{{ section.id }} .button", "custom_btn_color") + "\n<sticky-atc ");
  body = body.replaceAll("{{ product.featured_image | image_url: width: 500 }}", "{{ df_sticky_image | image_url: width: 500 }}")
    .replaceAll("{{ product.featured_image.alt | escape }}", "{{ df_sticky_image.alt | escape }}");
  const result = bindMedia(body, definition.settings, ["df_settings"], "df_settings", "df_virtual", "df_s_");
  return liquid("assign df_document = " + doc, "assign df_virtual = false", "assign df_settings = section.settings",
    "assign df_blocks = section.blocks", "assign df_gallery = product.media", "if df_document.main.has_ordered_gallery",
    "  assign df_gallery = " + gallery + " | default: product.media", "endif",
    "assign df_files = " + files, "assign df_now = 'now' | date: '%s' | times: 1000",
    "if df_document.version == 1", "  assign df_virtual = true", "  assign df_settings = df_document.main.settings",
    "  assign df_blocks = df_document.main.blocks", "endif", result.setup) + channels(result.markup) + schema(definition);
}

function navigation(theme) {
  return liquid("assign df_document = " + doc, "assign df_nav = df_document.navigation",
    "assign df_logo_accent = df_document.accent | default: product.metafields.dropflex.accent.value | default: '" + defaultAccent + "'",
    "if df_nav.settings.df_logo != nil",
    "  assign df_files = " + files, "  assign df_file = df_files[df_nav.settings.df_logo]",
    "  assign df_logo = df_file.preview_image", "endif") +
    "{% if settings.df_christmas %}{% render 'df-shrine-christmas' %}{% endif %}" +
    "{% if df_nav == blank or df_nav.enabled %}{% render 'df-shrine-landing-header', logo: df_logo, accent: df_logo_accent %}{% endif %}" +
    schema(theme.sections.header.schema);
}

function footer(theme) {
  return liquid("assign df_footer = " + doc + ".store_footer") +
    "{% if df_footer == blank or df_footer.enabled %}{% render 'df-shrine-landing-footer', footer: df_footer %}{% endif %}" +
    schema(theme.sections.footer.schema);
}

function group(original, nativeType, newType) {
  const id = original.order.find((key) => original.sections[key].type === nativeType);
  if (!id) throw new Error("Grupo original sin " + nativeType + ".");
  return { ...original, sections: { [id]: { ...original.sections[id], type: newType } }, order: [id] };
}

const region = liquid(
  "capture df_rendered",
  "assign df_now = 'now' | date: '%s' | times: 1000",
  "for df_entry in entries",
  "  if df_entry.starts != blank and df_entry.starts > df_now",
  "    continue", "  endif",
  "  if df_entry.expires != blank and df_entry.expires <= df_now",
  "    continue", "  endif",
  "  render 'df-shrine-entry', entry: df_entry, product: product",
  "endfor",
  "endcapture",
  "assign df_content = df_rendered | strip",
) + "{% if sticky and df_content != blank %}<df-shrine-sticky-header>{{ df_content }}</df-shrine-sticky-header>{% else %}{{ df_content }}{% endif %}";

function entry() {
  const sources = Object.keys(filesForType).map((type) =>
    "{%- when '" + type + "' -%}{% render 'df-shrine-" + type.replaceAll("_", "-") +
      "', df_id: entry.id, df_settings: entry.settings, df_blocks: entry.blocks, df_files: df_files, product: product %}");
  return liquid("assign df_files = " + files) + '<div id="{{ entry.id | escape }}" class="df-shrine-entry df-shrine-entry--{{ entry.type | replace: \'_\', \'-\' | escape }}">\n' +
    "{%- case entry.type -%}\n" + sources.join("\n") + "\n" +
    "{%- when 'description' -%}<div class=\"df-shrine-prose page-width\">{% for block in entry.blocks %}{% render 'df-shrine-description', block: block, product: product %}{% endfor %}</div>\n" +
    "{%- when 'accordion_note' -%}<div class=\"df-shrine-prose page-width\">{% for block in entry.blocks %}{% render 'df-shrine-accordion', block: block, product: product, df_virtual: true %}{% endfor %}</div>\n" +
    "{%- when 'shipping_timeline' -%}<div class=\"df-shrine-prose page-width\">{% for block in entry.blocks %}{% render 'df-shrine-shipping-checkpoints', block: block, df_virtual: true %}{% endfor %}</div>\n" +
    "{%- when 'recommendations' -%}{% render 'df-shrine-recommendations', df_settings: entry.settings, product: product, recommendations: recommendations %}\n" +
    "{%- endcase -%}\n</div>\n";
}

function layoutGroup(layout, name, model) {
  const native = "{% sections '" + name + "-group' %}";
  const managed = "{% sections 'df-shrine-" + name + "-group' %}";
  const render = "  {% render 'df-shrine-region', entries: df_document." + model + ", product: product %}";
  const stickyRender = name === "header" ? render.replace("product: product", "product: product, sticky: true") : render;
  const block = [
    "{% if request.page_type == 'product' and template.suffix == 'dropflex' %}",
    "  {% assign df_document = " + doc + " %}",
    stickyRender,
    "  " + managed,
    "{% else %}",
    "  " + native,
    "{% endif %}",
  ].join("\n");
  if (layout.includes(managed)) {
    const normalized = layout.replace(/\r\n/g, "\n");
    if (normalized.includes(block)) return layout;
    const previous = block.replace(stickyRender, render);
    if (normalized.includes(previous)) return normalized.replace(previous, block);
    throw new Error("El bloque de DropFlex para " + name + " fue modificado en Shopify.");
  }
  return replaceChecked(layout, native, block);
}

export function adaptLayout(source) {
  const withGroups = layoutGroup(layoutGroup(source, "header", "header"), "footer", "footer");
  const purchaseAssets = [
    "{% if request.page_type == 'product' and template.suffix == 'dropflex' %}",
    "  <script>window.ES_IS_PAGEBUILDER = true;</script>",
    "  {{ 'df-shrine-landing.css' | asset_url | stylesheet_tag }}",
    "  <script type=\"module\" src=\"{{ 'df-shrine-purchase.js' | asset_url }}\"></script>",
    "{% endif %}",
  ].join("\n");
  if (withGroups.replace(/\r\n/g, "\n").includes(purchaseAssets)) return withGroups;
  if (/df-shrine-(?:purchase\.js|landing\.css)/.test(withGroups)) {
    throw new Error("El bloque de compra de DropFlex fue modificado en Shopify.");
  }
  return replaceChecked(withGroups, "{{ content_for_header }}", purchaseAssets + "\n    {{ content_for_header }}");
}

export function adaptTheme(theme) {
  /** @type {Record<string, string>} */
  const output = {};
  for (const [type, file] of Object.entries(filesForType)) {
    if (type === "testimonials_video") continue;
    output["snippets/df-shrine-" + type.replaceAll("_", "-") + ".liquid"] = component(theme.sections[file], type);
  }
  output["snippets/df-shrine-entry.liquid"] = entry();
  output["snippets/df-shrine-decorative-icon.liquid"] = "{%- case name -%}\n" + Object.entries(decorativeIcons)
    .map(([key, { path }]) => `{%- when '${key}' -%}<path d="${path}" fill="none" stroke="{{ color | default: 'currentColor' | escape }}" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/>`)
    .join("\n") + "\n{%- endcase -%}\n";
  output["snippets/df-shrine-region.liquid"] = region;
  output["snippets/df-shrine-payment-original.liquid"] = theme.read("snippets/enri-pagos-urgencia.liquid")
    .replace("for type in shop.enabled_payment_types", "for type in df_native_codes");
  output["sections/df-shrine-main.liquid"] = mainSection(theme, output);
  output["sections/df-shrine-header.liquid"] = navigation(theme);
  output["sections/df-shrine-footer.liquid"] = footer(theme);
  output["sections/df-shrine-header-group.json"] = JSON.stringify(group(theme.header, "header", "df-shrine-header"), null, 2);
  output["sections/df-shrine-footer-group.json"] = JSON.stringify(group(theme.footer, "footer", "df-shrine-footer"), null, 2);
  output["sections/df-shrine-body.liquid"] =
    "{% assign df_document = " + doc + " %}\n{% if df_document.version == 1 %}" +
    "{% render 'df-shrine-region', entries: df_document.body, product: product %}{% endif %}\n" +
    schema({ name: "DropFlex · contenido", settings: [] });

  output["snippets/df-shrine-recommendations.liquid"] = theme.sections["related-products"].markup
    .replaceAll("section.settings", "df_settings");

  const baseline = theme.product.sections.main;
  const core = new Set(["title", "price", "variant_picker", "buy_buttons"]);
  const fallback = Object.fromEntries(Object.entries(baseline.blocks).filter(([, block]) => core.has(block.type)));
  output[themeTemplatePath] = JSON.stringify({
    sections: {
      main: { type: "df-shrine-main", settings: baseline.settings,
        blocks: fallback, block_order: baseline.block_order.filter((id) => Object.hasOwn(fallback, id)) },
      dfbody: { type: "df-shrine-body", settings: {} },
    },
    order: ["main", "dfbody"],
  }, null, 2);
  const originalLayout = theme.read(themeLayoutPath)
    .replace(/<!-- Hotjar Tracking Code for https:\/\/ceio\.store\/ -->\s*<script>[\s\S]*?<\/script>/, "");
  output[themeLayoutPath] = adaptLayout(originalLayout);
  output[themeSchemaPath] = withChristmasSetting(theme.read(themeSchemaPath));
  return output;
}
