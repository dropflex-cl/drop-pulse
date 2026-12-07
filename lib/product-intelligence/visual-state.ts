import "server-only";
import { carouselContentSchema } from "@/lib/ads/carousel";
import { z } from "zod";
import sharp from "sharp";
import { GALLERY_MAX, GALLERY_ROLES, slotKind } from "@/lib/page-images/catalog";
import { imagesForGeneration } from "@/lib/products/store";
import { componentLandingSchema } from "./component-generation";
import { contentVariants } from "@/lib/copy/variants";
import { componentCapabilityCatalog } from "./component-capabilities";
import { parseKnowledgeRead, graphRecords, strategyResponse } from "./knowledge";
import type { Principal } from "./policy";
import { persuasionRecordSchema, experienceRecordSchema } from "./persuasion-schemas";
import { visualReadSchema, vHash, targetKey, type VisualState } from "./visual-domain";
import { downloadVisual, visualStoredBytes, visualByteHash } from "./visual-media";
import { createVisualUrlSigner, stateVisualSigner } from "./visual-url-signer";
import { VISUAL_LIMITS, type VisualTarget } from "./visual-schemas";

const row = z.record(z.string(), z.unknown());
const sourceSchema = z.object({ ad_carousels: z.array(z.object({ id: z.string().uuid(), content: carouselContentSchema })).default([]), page_images: z.array(row).default([]), references: z.array(z.object({ id: z.string(), storage_path: z.string().nullable(), url: z.string().nullable(), mime_type: z.string().nullable().optional(),
  is_base: z.boolean(), is_cover: z.boolean(), excluded: z.boolean() })), gallery: z.array(row), gallery_shots: z.array(row), creative_concepts: z.array(row), scripts: z.array(row), video_shots: z.array(row),
  pdp: z.object({ plans: z.array(persuasionRecordSchema), experiences: z.array(experienceRecordSchema), landing: componentLandingSchema }) });
const sourceRead = z.object({ source: sourceSchema, knowledge: z.unknown().optional(), knowledge_projection: z.object({
  snapshot: row, stamp: z.string(), effective_scopes: z.unknown(), grant_expires_at: z.unknown(),
}).optional(), revision: z.number().optional() });
// Conserva únicamente en esta lectura los mismos bytes cuyo hash validó la identidad.
export const visualReferenceBytes = new WeakMap<VisualState, Buffer>();
function semantic(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(semantic);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).filter(([k]) => !["last_revision", "updated_at", "created_at"].includes(k) && value[k as keyof typeof value] !== undefined).map(([k, v]) => [k, semantic(v)]));
  return value;
}
export async function hydrateVisualState(raw: unknown, principal: Principal, productId: string): Promise<VisualState> {
  const parsed = sourceRead.parse(raw), src = parsed.source, projection = parsed.knowledge_projection;
  const read = parseKnowledgeRead(projection ? { ...projection, revision: parsed.revision, current_revision: parsed.revision,
    current_snapshot: projection.snapshot, current_knowledge: projection.snapshot.knowledge,
    internal_references: [], requested_strategy: null } : parsed.knowledge, principal, productId);
  const sign = createVisualUrlSigner();
  const live: VisualState["live"] = {}, targets: VisualState["targets"] = [];
  const add = (kind: string, key: string, value: unknown, blocked = false) => { live[`${kind}:${key}`] = { hash: vHash(semantic(value)), value, blocked }; };
  const refs = imagesForGeneration(src.references);
  let referenceBytes: Buffer | undefined;
  const references = await Promise.all(refs.map(async (r, i) => ({ id: r.id, storage_path: r.storage_path, mime_type: r.mime_type ?? null,
    is_base: i === 0, expires_at: new Date(Date.now() + VISUAL_LIMITS.snapshotSeconds * 1000).toISOString(), url: r.storage_path ? await sign("product-references", r.storage_path) : r.url })));
  if (refs[0]) {
    const r = refs[0];
    try {
      const bytes = r.storage_path ? await visualStoredBytes("product-references", r.storage_path) : await downloadVisual(r.url!);
      const meta = await sharp(bytes).metadata();
      add("reference", r.id, { id: r.id, content_hash: visualByteHash(bytes), mime_type: meta.format === "jpeg" ? "image/jpeg" : `image/${meta.format}`, width: meta.width, height: meta.height });
      referenceBytes = bytes;
    } catch { add("reference", r.id, { id: r.id, content_hash: null }, true); }
  }
  const selected = read.strategy;
  if (selected) {
    const { snapshot } = selected;
    // Each angle/fact has its own stamp. A price edit does not invalidate plain product photos.
    add("strategy", selected.id, { id: selected.id, positioning: snapshot.positioning, rationale: snapshot.rationale, persona: snapshot.persona,
      jtbd: snapshot.jtbd, pain: snapshot.pain, desires: snapshot.desires, objections: snapshot.objections }, selected.state !== "selected" || read.currentActiveStrategyId !== selected.id);
  }
  const graph = graphRecords(read.currentGraph);
  for (const { value } of read.currentGraph.angle) add("angle", value.id, value, value.lifecycle !== "active" || !selected?.snapshot.angles.some(a => a.id === value.id));
  for (const { value } of read.currentGraph.Fact) add("fact", value.id, value);
  for (const { value } of read.currentGraph.EvidenceLink) {
    const source = read.currentGraph.Source.find(s => s.value.id === value.source_id)?.value;
    add("evidence", value.id, { ...value, source }, !source);
  }
  add("pricing", "current", read.currentSnapshot.pricing, !read.currentSnapshot.pricing);
  add("policy", "current", read.currentSnapshot.settings, !read.currentSnapshot.settings);
  const state = visualReadSchema.parse({ ...raw as object, live, references, targets });
  stateVisualSigner(state, sign);
  if (referenceBytes) visualReferenceBytes.set(state, referenceBytes);
  for (const r of state.records.filter(r => r.kind === "identity")) add("identity", r.id, { identity_hash: r.payload.identity_hash }, ["archived", "rejected"].includes(r.status));
  for (const p of src.pdp.plans) {
    add("persuasion_plan", p.id, { version: p.revision, etag: p.etag, payload: p.payload }, p.payload.status === "archived");
    for (const section of p.payload.sections) add("persuasion_section", `${p.id}:${section.section_key}`, { section, claims: p.payload.claims.filter(c => section.claim_keys.includes(c.key)), beliefs: p.payload.beliefs.filter(b => section.belief_keys.includes(b.key)) }, p.payload.status === "archived");
  }
  const addTarget = (target: VisualTarget, value: unknown) => { const key = targetKey(target), etag = vHash(semantic(value)); targets.push({ key, etag, value: { target, detail: semantic(value) } }); live[`content_variant:${key}`] = { hash: etag, value, blocked: false }; };
  addTarget({ type: "gallery_shot", slot: "cover", shot_key: "general", position: null }, { slot: "cover", ratio: "1:1", editorial_role: GALLERY_ROLES[0] });
  for (let position = 1; position <= GALLERY_MAX; position++) addTarget({ type: "gallery_shot", slot: "gallery", shot_key: "general", position }, { slot: "gallery", position, ratio: "1:1", editorial_role: GALLERY_ROLES[position] });
  for (const shot of src.gallery_shots.filter(s => slotKind(String(s.slot)) === "benefit")) addTarget({ type: "gallery_shot", slot: String(shot.slot), shot_key: "general", position: null }, { slot: shot.slot, ratio: "3:4", shot: shot.payload });
  for (const content of src.pdp.landing.rows) {
    const native = componentCapabilityCatalog().find(c => c.component === content.component);
    for (const variant of contentVariants(content.content ?? content.proposal)) for (const slot of native?.image_slots ?? []) {
      for (let position = 1; position <= slot.max; position++) addTarget({ type: "landing_component", component: content.component, content_variant_key: variant.key, slot: slot.key, position },
        { variant: { ...variant, images: undefined }, slot, position, ...(content.component === "listing" ? { editorial_role: GALLERY_ROLES[slot.key === "cover" ? 0 : position] } : {}) });
    }
  }
  for (const exp of src.pdp.experiences.filter(e => e.payload.status !== "archived")) {
    add("landing_experience", exp.id, exp.payload);
    for (const section of exp.payload.sections) {
      const native = componentCapabilityCatalog().find(c => c.component === section.component);
      const content = src.pdp.landing.rows.find(r => r.component === section.component);
      const variant = content && contentVariants(content.content ?? content.proposal).find(v => v.key === section.content_variant_key);
      if (!variant) continue;
      for (const slot of native?.image_slots ?? []) addTarget({ type: "landing_section", experience_id: exp.id, content_variant_key: section.content_variant_key,
        section_key: section.section_key, component: section.component, slot: slot.key }, { section: { ...section, images: undefined, asset_refs: undefined, manual_overrides: undefined }, variant: { ...variant, images: undefined }, slot });
    }
  }
  for (const carousel of src.ad_carousels) for (const card of carousel.content.cards) addTarget({ type: "ad_carousel_card", carousel_id: carousel.id, card_key: card.key, ratio: carousel.content.ratio, slot: "image" },
    { name: carousel.content.name, art: carousel.content.art, card: { ...card, asset_id: undefined, media_id: undefined }, ratio: carousel.content.ratio });
  for (const c of src.creative_concepts) for (const ratio of ["1:1", "9:16"] as const) addTarget({ type: "creative_concept", concept_id: String(c.id), ratio, slot: "image" }, { concept: c.payload, input: c.input, ratio });
  for (const s of src.video_shots.filter(s => !s.superseded_at && ["keyframe", "b_roll"].includes(String(s.kind)))) {
    const script = src.scripts.find(r => r.id === s.script_id);
    if (script) addTarget({ type: "ugc_shot", script_id: String(s.script_id), video_shot_id: String(s.id), slot: s.kind === "keyframe" ? "keyframe" : "b_roll" }, { script: script.payload, approved_at: script.approved_at, key: s.key, kind: s.kind });
  }
  // Maps/arrays in state were cloned by Zod; use the populated instances.
  state.live = live; state.targets = targets;
  state.knowledge = { product: read.currentSnapshot.catalog, context: read.currentSnapshot.context, pricing: read.currentSnapshot.pricing, policies: read.currentSnapshot.settings,
    landing: src.pdp.landing, media: { selected_gifs: src.page_images.filter(i => i.slot === "gifs" && i.is_selected === true && !i.discarded_at && i.render_status === "succeeded" && i.storage_path).map(i => i.id),
      available_video_scripts: src.scripts.filter(s => s.final_storage_path && s.final_status !== "rejected").map(s => s.id) }, strategy: selected ? strategyResponse(selected, read, productId) : null, graph, persuasion_plans: src.pdp.plans, landing_experiences: src.pdp.experiences,
    ad_carousels: src.ad_carousels, gallery_requirements: src.gallery.map(r => ({ id: r.id, payload: r.payload })), creative_concepts: src.creative_concepts.map(c => ({ id: c.id, payload: c.payload })) };
  return state;
}
