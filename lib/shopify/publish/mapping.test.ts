import { effectivePage } from "@/lib/products/effective-page";
import { describe, expect, it } from "vitest";
import { CATALOG } from "@/lib/shopify/components/catalog";
import {
  descriptionHtml,
  fingerprint,
  MappingError,
  PACK_OPTION,
  productKeys,
  productMetafields,
  productSetInput,
  SLOT_METAFIELD,
  type ExistingProduct,
  type PublishInput,
} from "./mapping";

const LISTING = {
  title: "Corrector de postura ajustable",
  short_name: "Corrector de postura",
  short_description: "Te ayuda a mantener la espalda recta <mientras> trabajas.",
  offer_line: "2 por $39.990 · Paga al recibir",
  seo_title: "Corrector de postura ajustable",
  seo_description: "Corrector de postura con ajuste de velcro. Paga al recibir.",
};

const example = (id: string) => CATALOG.find((c) => c.id === id)!.examples[0];

function input(over: Partial<PublishInput> = {}): PublishInput {
  return {
    listing: LISTING,
    components: [
      { id: "benefit-usps", content: example("benefit-usps"), images: {} },
      { id: "image-with-benefits", content: example("image-with-benefits"), images: { main: ["page-media/a.png"] } },
      { id: "insta-story", content: example("insta-story"), images: { stories: ["page-media/s1.png", "page-media/s2.png", "page-media/s3.png"] } },
    ],
    reviews: [
      { id: "r1", author: "M***a", rating: 5, body: "Buenísimo", date: "2026-08-01", photos: ["product-references/r1a.jpg", "product-references/r1b.jpg"] },
      { id: "r2", author: "J***o", rating: 4, body: "Llegó bien", photos: [] },
    ],
    packs: [
      { units: 1, price: 24990, compareAt: 32990, label: "1 unidad", support: "Para probarlo" },
      { units: 2, price: 37990, compareAt: 65980, label: "2 unidades", badge: "Más elegido" },
      { units: 3, price: 49990, compareAt: 98970, label: "3 unidades" },
    ],
    accent: "#1F4BD8",
    gallery: [
      { key: "page-media/cover.png", alt: "Portada" },
      { key: "page-media/g1.png", alt: "Galería 1" },
    ],
    ...over,
  };
}

const gids = new Map(
  ["page-media/a.png", "page-media/s1.png", "page-media/s2.png", "page-media/s3.png", "product-references/r1a.jpg", "product-references/r1b.jpg", "page-media/cover.png", "page-media/g1.png"].map(
    (k, i) => [k, `gid://shopify/MediaImage/${i + 1}`],
  ),
);

const SIMPLE: ExistingProduct = {
  id: "gid://shopify/Product/1",
  options: [{ name: "Title", values: ["Default Title"] }],
  variants: [{ id: "gid://shopify/ProductVariant/10", sku: "CP-01", title: "Default Title", option: "Default Title" }],
};

describe("productSet", () => {
  it("publica beneficios aprobados de la ficha y elimina el metafield al retirarlos", () => {
    const benefits: NonNullable<PublishInput["listing"]["gallery_benefits"]> = [
      { icon: "hand", text: "Ajuste fácil" },
      { icon: "feather", text: "Ligero para usarlo a diario" },
      { icon: "eye", text: "Discreto bajo la ropa" },
    ];
    const result = productMetafields(
      input({ listing: { ...LISTING, gallery_benefits: benefits } }),
      gids,
    );
    expect(
      JSON.parse(result.set.find((m) => m.key === "gallery_benefits")!.value),
    ).toEqual({ items: benefits });
    expect(result.remove).not.toContain("gallery_benefits");
    expect(productMetafields(input(), gids).remove).toContain(
      "gallery_benefits",
    );
    expect(productKeys()).toContain("gallery_benefits");
  });
  it("publica una sola variante, la de 1 unidad: los packs no son variantes (Dropi recibe la cantidad)", () => {
    const p = productSetInput(input(), SIMPLE, gids);
    expect(p.productOptions).toEqual([{ name: "Title", values: [{ name: "Default Title" }] }]);
    expect(p.variants).toEqual([
      { id: "gid://shopify/ProductVariant/10", optionValues: [{ optionName: "Title", name: "Default Title" }], price: "24990.00", compareAtPrice: "32990.00", inventoryPolicy: "CONTINUE", inventoryItem: { tracked: false } },
    ]);
    expect(p.files).toEqual([{ id: "gid://shopify/MediaImage/7" }, { id: "gid://shopify/MediaImage/8" }]);
    expect(p.seo).toEqual({ title: LISTING.seo_title, description: LISTING.seo_description });
  });

  it("un producto que tenía los packs como variantes conserva la de 1 unidad y borra las demás", () => {
    const legacy: ExistingProduct = {
      ...SIMPLE,
      options: [{ name: PACK_OPTION, values: ["1 unidad", "2 unidades", "3 unidades"] }],
      variants: ["2 unidades", "1 unidad", "3 unidades"].map((o, i) => ({ id: `v${i}`, sku: o === "1 unidad" ? "CP-01" : `CP-01-${o[0]}x`, title: o, option: o })),
    };
    const p = productSetInput(input(), legacy, gids);
    expect(p.productOptions).toEqual([{ name: "Title", values: [{ name: "Default Title" }] }]);
    expect(p.variants.map((v) => v.id)).toEqual(["v1"]);
    expect(p.variants[0]).toMatchObject({ price: "24990.00", optionValues: [{ optionName: "Title", name: "Default Title" }] });
  });

  it("sin packs deja una sola variante con el precio de 1 unidad", () => {
    const p = productSetInput(input({ packs: [{ units: 1, price: 24990 }] }), SIMPLE, gids);
    expect(p.variants).toEqual([
      { id: "gid://shopify/ProductVariant/10", optionValues: [{ optionName: "Title", name: "Default Title" }], price: "24990.00", compareAtPrice: null, inventoryPolicy: "CONTINUE", inventoryItem: { tracked: false } },
    ]);
  });

  it("toda variante queda a la venta sin inventario, también la de 1 unidad", () => {
    for (const packs of [input().packs, [{ units: 1, price: 24990 }], []]) {
      for (const v of productSetInput(input({ packs }), SIMPLE, gids).variants) {
        expect(v).toMatchObject({ inventoryPolicy: "CONTINUE", inventoryItem: { tracked: false } });
      }
    }
  });

  it("no toca un producto con variantes propias", () => {
    const colors: ExistingProduct = { ...SIMPLE, options: [{ name: "Color", values: ["Rojo", "Azul"] }] };
    expect(() => productSetInput(input(), colors, gids)).toThrow(MappingError);
  });

  it("la descripción va escapada, sin marcas de negrita", () => {
    const html = descriptionHtml(input());
    expect(html).toContain("&lt;mientras&gt;");
    expect(html).not.toContain("**");
    expect(html).toMatch(/^<p>.*<\/p><ul><li><strong>/);
  });
});

describe("metafields", () => {
  it("publica el ícono común de la página y lo retira al restaurar el del tema", () => {
    const saved = input({ storefrontIcon: "paw" });
    expect(productMetafields(saved, gids).set).toContainEqual(expect.objectContaining({
      key: "storefront_icon", type: "single_line_text_field", value: "paw",
    }));
    expect(productMetafields(input(), gids).remove).toContain("storefront_icon");
    expect(fingerprint(saved)).not.toBe(fingerprint(input()));
  });
  it("publica urgencia manual y conserva el texto vacío que la oculta", () => {
    for (const urgency_text of ["Últimas unidades disponibles", ""]) {
      const content = { ...(example("inventory") as object), urgency_text };
      const { set } = productMetafields(input({ components: [{ id: "inventory", content, images: {} }] }), gids);
      expect(JSON.parse(set.find(m => m.key === "inventory")!.value)).toEqual(content);
    }
  });
  it("publica el contenido de cada componente en uso, sus fotos y los datos reales", () => {
    const { set } = productMetafields(input(), gids);
    const by = new Map(set.map((m) => [m.key, m]));
    expect(JSON.parse(by.get("benefit_usps")!.value)).toEqual(example("benefit-usps"));
    expect(by.get("image_with_benefits_image")).toEqual({ namespace: "dropflex", key: "image_with_benefits_image", type: "file_reference", value: "gid://shopify/MediaImage/1" });
    expect(JSON.parse(by.get("insta_story_media")!.value)).toHaveLength(3);
    expect(by.get("accent")!.value).toBe("#1f4bd8");
    expect(by.get("subtitle")!.value).toBe(LISTING.short_description);
    const offer = JSON.parse(by.get("offer")!.value);
    expect(offer.offer_line).toBe(LISTING.offer_line);
    // Precios en centavos, como Liquid: la tarjeta los muestra y df-pack-offers los compara con EasySell.
    expect(offer.packs[0]).toEqual({ units: 1, label: "1 unidad", price: 2499000, compare_at: 3299000, support: "Para probarlo" });
    expect(offer.packs[1]).toEqual({ units: 2, label: "2 unidades", price: 3799000, compare_at: 6598000, badge: "Más elegido" });
    const reviews = JSON.parse(by.get("reviews")!.value);
    expect(reviews.items[0]).toMatchObject({ id: "r1", image_from: 0, image_count: 2, date: "2026-08-01" });
    expect(reviews.items[1]).toMatchObject({ id: "r2", image_from: 2, image_count: 0 });
    expect(JSON.parse(by.get("review_summary")!.value)).toEqual({ rating: 4.5, count: 2, five: 1, positive: 2 });
    expect(JSON.parse(by.get("reviews_images")!.value)).toHaveLength(2);
  });

  it("publica las fotos de las 30 reseñas (3 por reseña), no solo las de las primeras", () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ id: `r${i}`, author: "M***a", rating: 5, body: "Bien", photos: [0, 1, 2].map((k) => `product-references/r${i}-${k}.jpg`) }));
    const all = new Map(many.flatMap((r) => r.photos).map((k, i) => [k, `gid://shopify/MediaImage/${100 + i}`]));
    const by = new Map(productMetafields(input({ reviews: many }), all).set.map((m) => [m.key, m]));
    expect(JSON.parse(by.get("reviews_images")!.value)).toHaveLength(90);
    expect(JSON.parse(by.get("reviews")!.value).items[29]).toMatchObject({ id: "r29", image_from: 87, image_count: 3 });
  });

  it("publica todas las reseñas y limita la nota agregada al rango comercial", () => {
    const many = Array.from({ length: 81 }, (_, i) => ({ id: `r${i}`, author: "M***a", rating: i < 30 ? 5 : 3, body: `Reseña ${i}`, photos: [] }));
    const by = new Map(productMetafields(input({ reviews: many }), new Map()).set.map(m => [m.key, m]));
    expect(JSON.parse(by.get("reviews")!.value).items).toHaveLength(81);
    expect(JSON.parse(by.get("review_summary")!.value)).toEqual({ count: 81, rating: 4.4, five: 30, positive: 30 });
    expect(JSON.parse(by.get("reviews")!.value).items[80].rating).toBe(3);
  });

  it("activa los apoyos por defecto y conserva las desactivaciones explícitas al publicar", () => {
    const state = (disabledConversionComponents?: string[]) => {
      const { set } = productMetafields(input({ disabledConversionComponents }), gids);
      return JSON.parse(set.find(m => m.key === "conversion_supports")!.value);
    };
    expect(state()).toEqual({ schema_version: "1.0", disabled_components: [] });
    expect(state(["review-wall", "inventory", "review-wall", "pain-block", "unknown"])).toEqual({
      schema_version: "1.0", disabled_components: ["inventory", "pain-block", "review-wall"],
    });
  });

  it("borra lo que ya no va: componentes retirados, reseñas y acento vacíos", () => {
    const { set, remove } = productMetafields(input({ components: [], reviews: [], accent: null }), gids);
    expect(set.map((m) => m.key).sort()).toEqual(["conversion_supports", "offer", "subtitle"]);
    expect(remove).toContain("benefit_usps");
    expect(remove).toContain("insta_story_media");
    expect(remove).toContain("reviews");
    expect(remove).toContain("accent");
    expect(remove).not.toContain("subtitle");
  });

  it("cada espacio de imagen tiene su metafield y el catálogo lo declara", () => {
    for (const c of CATALOG) {
      for (const slot of c.imageSlots ?? []) {
        const meta = SLOT_METAFIELD[c.id]?.[slot.key];
        expect(meta, `${c.id}.${slot.key}`).toBeDefined();
        expect(c.media.map((m) => m.key)).toContain(meta!.key);
      }
    }
    expect(new Set(productKeys()).size).toBe(productKeys().length);
  });

  it("gif-strip publica sus textos y los GIF de Imágenes en su orden", () => {
    const gifGids = new Map([...gids, ["page-media/gif-2.webp", "gid://shopify/MediaImage/92"], ["page-media/gif-1.webp", "gid://shopify/MediaImage/91"]]);
    const gif = { id: "gif-strip", content: example("gif-strip"), images: { gifs: ["page-media/gif-2.webp", "page-media/gif-1.webp"] } };
    const { set, remove } = productMetafields(input({ components: [gif] }), gifGids);
    expect(JSON.parse(set.find((m) => m.key === "gif_strip")!.value)).toEqual(example("gif-strip"));
    const media = set.find((m) => m.key === "gif_strip_media")!;
    expect(media.type).toBe("list.file_reference");
    expect(JSON.parse(media.value)).toEqual(["gid://shopify/MediaImage/92", "gid://shopify/MediaImage/91"]);
    // Sin el componente en uso, sus dos metafields se bajan de la tienda.
    const off = productMetafields(input({ components: [] }), gifGids);
    expect(off.remove).toEqual(expect.arrayContaining(["gif_strip", "gif_strip_media"]));
    expect(remove).not.toContain("gif_strip_media");
  });

  it("pain-block publica su json sin archivos y se baja si deja de usarse", () => {
    const pain = { id: "pain-block", content: example("pain-block"), images: {} };
    const { set, remove } = productMetafields(input({ components: [pain] }), gids);
    const meta = set.find((m) => m.key === "pain_block")!;
    expect(meta).toMatchObject({ namespace: "dropflex", type: "json" });
    expect(JSON.parse(meta.value)).toEqual(example("pain-block"));
    expect(set.filter((m) => m.key.startsWith("pain_block"))).toHaveLength(1);
    expect(remove).not.toContain("pain_block");
    expect(productMetafields(input({ components: [] }), gids).remove).toContain("pain_block");
  });

  it("la huella cambia con lo aprobado", () => {
    expect(fingerprint(input())).toBe(fingerprint(input()));
    expect(fingerprint(input())).not.toBe(fingerprint(input({ accent: "#000000" })));
  });
});


describe("videos UGC por variante", () => {
  it("comparte el pool, respeta orden y separa default/hook sin publicar IDs privados", () => {
    const videoGids=new Map([["video/a","gid://shopify/Video/1"],["video/b","gid://shopify/Video/2"]]);
    const content=[{key:"default",angle_id:null,hook_id:null,content:{heading:"Mira el producto",script_ids:["private-a"]}},
      {key:"hook",angle_id:"desk",hook_id:"a",content:{heading:"Mira cómo se ordena",script_ids:["private-b","private-a"]}}];
    const mapped=productMetafields(input({components:[{id:"ugc-slider",content,images:{videos:["video/a"]},variantImages:[{key:"default",images:{videos:["video/a"]}},{key:"hook",images:{videos:["video/b","video/a"]}}]}]}),videoGids);
    const json=JSON.parse(mapped.set.find((m)=>m.key==="ugc_slider")!.value);
    expect(json.map((v: {media_indices:object})=>v.media_indices)).toEqual([{videos:[0]},{videos:[1,0]}]);
    expect(mapped.set.find((m)=>m.key==="ugc_slider")!.value).not.toContain("script_ids");
    expect(JSON.parse(mapped.set.find((m)=>m.key==="ugc_videos_variants")!.value)).toEqual(["gid://shopify/Video/1","gid://shopify/Video/2"]);
    expect(JSON.parse(mapped.set.find((m)=>m.key==="ugc_videos")!.value)).toEqual(["gid://shopify/Video/1"]);
  });
});

it("publica galería y comunidad en el orden específico del hook", () => {
  const community = "community-photos";
  const primary = { key: "default", angle_id: null, hook_id: null, content: LISTING };
  const hook = { key: "desk-hook", angle_id: "desk", hook_id: "hook", content: LISTING };
  const a = { key: "a", alt: "Portada" };
  const b = { key: "b", alt: "Uso real" };
  const payload = input({
    listingVariants: [primary, hook],
    listingGalleries: { default: [a, b], "desk-hook": [b, a] },
    components: [{
      id: community,
      content: [{ ...primary, content: { heading: "Fotos de la comunidad" } }, { ...hook, content: { heading: "En sus escritorios" } }],
      images: { photos: ["a"] },
      variantImages: [{ key: hook.key, images: { photos: ["b", "a"] } }],
    }],
  });
  const { set } = productMetafields(payload, new Map([["a", "gid://shopify/MediaImage/1"], ["b", "gid://shopify/MediaImage/2"]]));
  const value = (key: string) => JSON.parse(set.find(field => field.key === key)!.value);
  expect(value("landing_gallery")).toEqual(["gid://shopify/MediaImage/1", "gid://shopify/MediaImage/2"]);
  expect(value("landing_listing")[1]).toMatchObject({ key: hook.key, gallery_indices: [1, 0] });
  expect(value("community_photos")[1]).toMatchObject({ key: hook.key, media_indices: { photos: [1, 0] } });
  expect(effectivePage(payload, { angle_id: "desk", hook_id: "hook" })).toMatchObject({
    gallery: [b, a],
    components: [{ id: community, content: { heading: "En sus escritorios" }, images: { photos: ["b", "a"] } }],
  });
});

it("conserva la posición de las imágenes opcionales del mecanismo al publicar", () => {
  const gid = "gid://shopify/MediaImage/1";
  const content = { heading: "Cómo funciona" };
  const { set } = productMetafields(input({
    components: [{ id: "mechanism", content, images: { steps: ["", "b"] } }],
  }), new Map([["b", gid]]));
  const value = (key: string) => JSON.parse(set.find(field => field.key === key)!.value);

  expect(value("mechanism")).toEqual([
    { key: "default", angle_id: null, hook_id: null, content, media_indices: { main: [], steps: [null, 0] } },
  ]);
  expect(value("mechanism_steps_variants")).toEqual([gid]);
});
