import { describe, expect, it } from "vitest";
import { CATALOG, componentImageSlots } from "@/lib/shopify/components/catalog";
import { COMPONENT_ARGUMENTS, componentGenerationContext, pdpCompletionReport } from "./component-generation";
import { visualFixture } from "./visual-fixtures";
import { makeVisualRecord, prepareIdentity, prepareIteration, prepareVisualPlan, prepareBindings, prepareVisualReview, recordRef, targetKey, vHash } from "./visual-domain";
import { parseToolInput, parseToolOutput } from "./validation";

function contextFixture() {
  const f = visualFixture();
  f.state.knowledge = { product: { title: "Organizador" }, context: null, pricing: { price: 24990 }, policies: {}, graph: {},
    strategy: { id: f.strategy, snapshot: { angles: [{ id: f.angle, hook: "Cada útil en su lugar" }] } },
    landing: { rows: CATALOG.map(c => ({ component: c.id, content: c.examples[0], proposal: null, enabled: true, status: "approved", images: [] })),
      image_catalog: [{ source: "reference", id: f.reference }], review_count: 0, reviews: [] } };
  return f;
}
describe("Contexto de cada componente desde el tema y el hook", () => {
  it("descubre la secuencia de Petspup antes de los apoyos de DropFlex", () => {
    const { state } = contextFixture();
    const { template } = componentGenerationContext(state, "comparison-table");
    expect(template.body_order.slice(0, 8)).toEqual([
      "ugc-slider", "comparison-table", "mechanism", "faq-and-text", "community-photos",
      "offer-ticker", "guarantee", "review-wall",
    ]);
    expect(template.body_order.indexOf("before-after")).toBeGreaterThan(7);
    expect(pdpCompletionReport(state).template).toEqual(template);
  });
  it("descubre urgencia manual opcional sin convertirla en un requisito de stock", () => {
    const f = contextFixture();
    const context = componentGenerationContext(f.state, "inventory");
    expect(context.component.schema).toMatchObject({ anyOf: expect.arrayContaining([
      expect.objectContaining({ anyOf: expect.arrayContaining([
        expect.objectContaining({ properties: expect.objectContaining({ urgency_text: expect.objectContaining({ type: "string", maxLength: 48 }) }) }),
      ]) }),
    ]) });
    expect(context.component.rules.join(" ")).toContain("sin consultar el stock");
    expect(pdpCompletionReport(f.state).summary.content_pending).not.toContain("inventory");
  });
  it.each(["use-cases", "usage-steps"])("%s: descubre image_only y reporta su imagen requerida", id => {
    const slot = id === "use-cases" ? "cases" : "steps";
    const f = contextFixture();
    const k = f.state.knowledge as { landing: { rows: { component: string; content: unknown; images: { slot: string; source: string; id: string }[] }[] } };
    const row = k.landing.rows.find(r => r.component === id)!;
    row.content = { display_mode: "image_only", image_alt: "Tres usos del organizador en casa, en el trabajo y al guardar tus útiles." };
    const context = componentGenerationContext(f.state, id);
    expect(JSON.stringify(context.component.schema)).toContain('"image_only"');
    expect(context.component.image_slots[0]).toMatchObject({ key: slot, min: 1 });
    expect(pdpCompletionReport(f.state).summary.content_pending).not.toContain(id);
    expect(pdpCompletionReport(f.state).summary.images_pending).toContain(id);
    row.images = [{ slot, source: "reference", id: f.reference }];
    expect(pdpCompletionReport(f.state).summary.images_pending).not.toContain(id);
  });
  it("desarrolla reseñas propias sin marcarlas pendientes por falta de importación", () => {
    const f = contextFixture();
    const knowledge = f.state.knowledge as { landing: { rows: { component: string; content: unknown }[] } };
    for (const component of ["review-slider", "review-wall"]) {
      knowledge.landing.rows.find(row => row.component === component)!.content = {
        heading: "Una rutina más organizada", items: [{ body: "Encuentro mis útiles fácilmente al trabajar.", name: "Ana" }, { body: "Mantengo cada herramienta cerca de mi escritorio.", name: "Luis" }],
      };
      const context = componentGenerationContext(f.state, component);
      expect(context.component.rules.join(" ")).not.toMatch(/nunca redactar|Solo elegir ids|Solo seleccionar ids/);
      expect(context.instructions.join(" ")).toContain("testimonios reales");
    }
    const report = pdpCompletionReport(f.state);
    for (const component of ["review-slider", "review-wall"]) {
      expect(report.summary.content_pending).not.toContain(component);
      expect(report.summary.media_pending).not.toContain(component);
    }
  });
  it("cubre el catálogo completo con tareas argumentales distintas y contratos nativos", () => {
    const f = contextFixture(), ids = ["listing", ...CATALOG.map(c => c.id)];
    expect(Object.keys(COMPONENT_ARGUMENTS).sort()).toEqual([...ids].sort());
    expect(new Set(Object.values(COMPONENT_ARGUMENTS)).size).toBe(ids.length);
    for (const id of ids) {
      const result = componentGenerationContext(f.state, id);
      expect(result.primary_direction?.hook).toBe("Cada útil en su lugar");
      expect(result.other_arguments).toHaveLength(ids.length - 1);
      expect(JSON.stringify(result.component.schema)).toContain('"properties"');
      expect(result.canonical_reference).toMatchObject({ id: f.reference, content_hash: f.hash });
      expect(result.component.image_slots).toEqual(componentImageSlots(id));
      expect(parseToolOutput("get_component_generation_context", { ok: true, request_id: f.product, product_id: f.product, revision: 3,
        data: { etag: f.state.etag, dependency_stamp: f.state.dependency_stamp, ...result } }).ok).toBe(true);
    }
  });
  it("reporta vacíos, errores y medios faltantes conservando ocultos y descartados", () => {
    const f = contextFixture(), k = f.state.knowledge as ReturnType<typeof contextFixture>["state"]["knowledge"] & { landing: { rows: { component: string; content: unknown; enabled: boolean; status: string }[] } };
    k.landing.rows.find(r => r.component === "mechanism")!.content = { state: "empty" };
    k.landing.rows.find(r => r.component === "pain-block")!.content = {};
    k.landing.rows.find(r => r.component === "use-cases")!.enabled = false;
    k.landing.rows.find(r => r.component === "guarantee")!.status = "rejected";
    const before = JSON.stringify(f.state), result = pdpCompletionReport(f.state);
    expect(result.summary.content_pending).toEqual(expect.arrayContaining(["listing", "mechanism", "pain-block"]));
    expect(result.summary.content_pending).not.toContain("use-cases");
    expect(result.summary.media_pending).toEqual(expect.arrayContaining(["gif-strip", "ugc-slider"]));
    expect(result.summary.media_pending).not.toContain("review-slider");
    expect(result.summary.images_pending).toContain("insta-story");
    expect(result.components.find(c => c.component === "pain-block")!.variants[0].missing_fields.length).toBeGreaterThan(0);
    expect(result.components.find(c => c.component === "guarantee")!.discarded).toBe(true);
    expect(JSON.stringify(f.state)).toBe(before);
  });
  it("aísla destinos por variante, slot y posición y comprueba el formato nativo", () => {
    const f = contextFixture(), assetId = f.identity;
    f.state.files = [{ id: assetId, bucket: "page-media", storage_path: "a.webp", mime_type: "image/webp", width: 600, height: 600, size_bytes: 100, sha256: f.hash }];
    const asset = makeVisualRecord(f.state, "asset", { file_id: assetId }, "approved");
    f.state.records.push(asset);
    const targets = [1, 2, 3].map(position => ({ type: "landing_component" as const, component: "insta-story", content_variant_key: "default", slot: "stories", position }));
    expect(new Set(targets.map(targetKey)).size).toBe(3);
    for (const target of targets) f.state.targets.push({ key: targetKey(target), etag: f.hash, value: { target, detail: { slot: { ratio: "9:16" } } } });
    const bindings = prepareBindings(f.state, asset.id, targets.map(target => ({ target, target_etag: f.hash })));
    f.state.records.push(...bindings);
    expect(() => prepareVisualReview(f.state, { record_id: bindings[0].id, decision: "select", reason: "", tags: [] })).toThrow("formato del destino");
    expect(parseToolInput("get_component_generation_context", { product_id: f.product, component: "insta-story" })).toMatchObject({ content_variant_key: "default" });
    expect(() => componentGenerationContext(f.state, "insta-story", "missing")).toThrow("variante no existe");
  });
  it("asigna una foto original de Comunidad aunque su proporción difiera de la tarjeta", () => {
    const { state, identity, hash } = contextFixture();
    const slot = componentGenerationContext(state, "community-photos").component.image_slots[0];
    expect(slot).toMatchObject({ key: "photos", ratio: "4:5", fit: "cover", max: 8 });
    state.files = [{ id: identity, bucket: "page-media", storage_path: "authorized.webp", mime_type: "image/webp", width: 900, height: 1200, size_bytes: 100, sha256: hash }];
    const asset = makeVisualRecord(state, "asset", { file_id: identity }, "approved");
    state.records.push(asset);
    const target = { type: "landing_component" as const, component: "community-photos", content_variant_key: "default", slot: "photos", position: 8 };
    state.targets.push({ key: targetKey(target), etag: hash, value: { target, detail: { slot } } });
    const [binding] = prepareBindings(state, asset.id, [{ target, target_etag: hash }]);
    state.records.push(binding);
    expect(prepareVisualReview(state, { record_id: binding.id, decision: "select", reason: "", tags: [] })[0]).toMatchObject({ status: "selected" });
  });
  it("una toma nueva usa la base vigente; el cambio no invalida archivos ni planes existentes", () => {
    const f = contextFixture(), identity = prepareIdentity(f.state, f.identityInput);
    f.state.records.push(identity); f.state.live[`identity:${identity.id}`] = { hash: f.hash, value: identity.payload, blocked: false };
    f.plan.identity_ref = recordRef(identity);
    const plan = prepareVisualPlan(f.state, f.plan); f.state.records.push(plan);
    const input = { plan_ref: recordRef(plan), shot_key: "hero", parent_asset_id: null, reference_asset_ids: [], based_on_review_ids: [], resolved_instruction: null, source_system: "chatgpt", model: null };
    expect(prepareIteration(f.state, input).payload.reference_image_ids).toEqual([f.reference]);
    f.state.live[`reference:${f.reference}`].value = { content_hash: vHash("new bytes") };
    expect(() => prepareIteration(f.state, input)).toThrow("imagen base cambió");
    expect(f.state.records.find(r => r.id === plan.id)).toBe(plan);
  });
});
