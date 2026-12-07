import { z } from "zod";
import { GALLERY_MAX } from "@/lib/page-images/catalog";
import { LANDING_COMPONENT_IDS } from "./landing-schemas";
import { persuasionJobSchema } from "./persuasion-schemas";

export const VISUAL_LIMITS = { plans: 20, shots: 30, assets: 200, records: 1000, pageSize: 12, uploadBytes: 15 * 1024 * 1024,
  minSide: 600, maxPixels: 40_000_000, snapshotSeconds: 900, uploadSeconds: 900 } as const;
export const visualUuid = z.string().uuid(), visualHash = z.string().regex(/^[a-f0-9]{64}$/);
const key = z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/), text = z.string().trim().min(1).max(2000);
const strings = z.array(text).max(30), ids = z.array(visualUuid).max(50).refine(v => new Set(v).size === v.length);
export const visualRefSchema = z.strictObject({ id: visualUuid, version: z.number().int().positive().safe().optional().default(1), etag: visualHash.optional().default("0".repeat(64)) });
export const visualDependencySchema = z.strictObject({ kind: z.enum(["reference", "identity", "strategy", "angle", "persuasion_plan", "persuasion_section", "fact", "evidence", "pricing", "policy", "content_variant", "landing_experience"]),
  key: z.string().min(1).max(200), content_hash: visualHash, usage: z.enum(["identity", "message", "visual_result", "overlay", "binding"]) });
export const visualValiditySchema = z.strictObject({ state: z.enum(["current", "needs_review", "blocked"]),
  reasons: z.array(z.strictObject({ code: key, dependency_key: z.string().max(200), message: text })).max(100) });
export const visualIdentitySchema = z.strictObject({ canonical_reference_image_id: visualUuid, reference_content_hash: visualHash,
  reference_mode: z.enum(["strict_product_identity", "guided_reference"]), identity_description: text,
  preserve: strings.min(1), allowed_variations: strings, forbidden_variations: strings });
export const visualShotSchema = z.strictObject({ shot_key: key, shot_family: key, name: text.max(120),
  priority: z.enum(["must_have", "recommended", "optional"]), channel: z.enum(["pdp", "gallery", "ad", "ugc", "email", "general"]),
  angle_id: visualUuid.nullable(), landing_angle_id: key.nullable(), landing_hook_id: key.nullable(),
  persuasion_plan_ref: visualRefSchema.nullable(), section_key: key.nullable(), persuasion_job: z.union([persuasionJobSchema, z.enum(["proof", "trust"])]),
  belief_keys: z.array(key).max(20), fact_ids: ids, evidence_ids: ids, claim_keys: z.array(key).max(40),
  objective: text.describe("Qué problema del hook resuelve esta pieza y qué beneficio concreto debe entender el comprador."), product_identity: z.literal("inherit"), product_role: z.enum(["hero", "supporting", "absent"]),
  representation: z.enum(["product_depiction", "illustrative_demo", "real_evidence"]),
  scene: z.strictObject({ environment: text, location: text, surface: text.nullable(), action: text, props: strings, lighting: text,
    result: text.nullable().describe("Resultado deseado visible conectado con la acción del producto; en antes/después describe qué cambia manteniendo condiciones comparables. null si no aplica."), people: z.strictObject({ allowed: z.boolean(), face_visible: z.boolean(), description: text.nullable() }) }),
  composition: z.strictObject({ aspect_ratio: z.enum(["1:1", "3:4", "4:5", "9:16", "16:9"]), camera: text, framing: text,
    product_prominence: z.enum(["low", "medium", "high", "hero"]), negative_space: text.nullable(), focus: text.nullable() }),
  message: z.strictObject({ takeaway: text.describe("Una idea de solución o beneficio dentro del hook elegido; no un eslogan intercambiable ni un atributo sin consecuencia para el comprador."), overlay_text: text.max(500).nullable() }), avoid: strings, generation_required: z.boolean(),
});
export const visualPlanSchema = z.strictObject({ name: text.max(120), strategy_id: visualUuid, identity_ref: visualRefSchema,
  visual_system: z.strictObject({ world: z.enum(["real_home", "studio_color", "studio", "native_phone", "clean_explainer"]),
    palette: text, lighting: text, photography_style: text, typography: text.nullable(), mood: text, consistency_notes: text.describe("Dirección de arte común de la serie: conserva paleta, tipografía, luz, fotografía y recursos gráficos vigentes mientras cambian escenas y encuadres; en antes/después mantiene condiciones comparables.") }),
  shots: z.array(visualShotSchema).min(1).max(VISUAL_LIMITS.shots).refine(v => new Set(v.map(s => s.shot_key)).size === v.length) });
export const visualTargetSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("ad_carousel_card"), carousel_id: visualUuid, card_key: key, ratio: z.enum(["1:1", "4:5"]), slot: z.literal("image") }),
  z.strictObject({ type: z.literal("gallery_shot"), shot_key: key, slot: z.string().regex(/^(cover|gallery|benefit-[a-z0-9_-]{1,64})$/), position: z.number().int().min(1).max(GALLERY_MAX).nullable() }),
  z.strictObject({ type: z.literal("landing_section"), experience_id: visualUuid, content_variant_key: key, section_key: key, component: key, slot: key }),
  z.strictObject({ type: z.literal("landing_component"), component: z.enum(LANDING_COMPONENT_IDS as [string, ...string[]]), content_variant_key: key, slot: key, position: z.number().int().min(1).max(10) }),
  z.strictObject({ type: z.literal("creative_concept"), concept_id: visualUuid, ratio: z.enum(["1:1", "9:16"]), slot: z.literal("image") }),
  z.strictObject({ type: z.literal("ugc_shot"), script_id: visualUuid, video_shot_id: visualUuid, slot: z.enum(["keyframe", "b_roll"]) }),
]);
const read = { product_id: visualUuid };
const cursor = z.string().min(1).max(1000).optional();
export const visualWriteSchema = z.strictObject({ ...read, schema_version: z.literal("1.0"), expected_revision: z.number().int().nonnegative().safe().optional().default(Number.MAX_SAFE_INTEGER),
  expected_etag: visualHash.or(z.literal("")).optional().default(""), expected_dependency_stamp: visualHash.or(z.literal("")).optional().default(""), idempotency_key: z.string().regex(/^[A-Za-z0-9._:-]{8,128}$/).optional().default(() => crypto.randomUUID()), dry_run: z.boolean().default(false) });
const write = visualWriteSchema.shape;
// Contrato del host: ID opaco y MIME informativo; la URL y los bytes se validan al ingerir.
// https://developers.openai.com/plugins/reference#define-file-inputs
export const chatgptVisualFileSchema = z.strictObject({ download_url: z.string().url().max(8000).refine(v => new URL(v).protocol === "https:"),
  file_id: z.string().min(1).max(2000), mime_type: z.string().max(200).optional(), file_name: z.string().max(200).optional() });
export const visualTransferEventSchema = z.strictObject({ event_id: visualUuid, attempt_id: visualUuid,
  stage: z.enum(["reference_download", "host_upload", "followup", "tool_execution", "ingestion"]), state: z.enum(["started", "succeeded", "failed"]),
  duration_ms: z.number().int().min(0).max(300000), reference_image_id: visualUuid.optional(), reference_content_hash: visualHash.optional(),
  iteration_id: visualUuid.optional(), operation_id: visualUuid.optional(), error_code: z.string().regex(/^[A-Z_]{1,80}$/).optional(), tool: z.string().regex(/^[a-z_]{1,80}$/).optional() });
export const visualReadinessSchema = z.strictObject({ ready: z.boolean(), current_strategy_id: visualUuid.nullable(), current_identity_ref: visualRefSchema.nullable(),
  next_action: z.enum(["generate", "approve_identity", "reconcile_plan", "approve_plan"]), reasons: z.array(z.strictObject({ code: key, message: text })).max(10) });
export const visualInputSchemas = {
  get_component_generation_context: z.strictObject({ ...read, component: z.enum(LANDING_COMPONENT_IDS as [string, ...string[]]), content_variant_key: key.default("default") }),
  get_pdp_completion_report: z.strictObject({ ...read, cursor }),
  record_visual_transfer_event: z.strictObject({ ...read, event: visualTransferEventSchema }),
  get_visual_transfer_history: z.strictObject({ ...read, attempt_id: visualUuid.optional() }),
  get_visual_generation_context: z.strictObject({ ...read, strategy_id: visualUuid.optional(), angle_id: visualUuid.optional(), channel: z.enum(["pdp", "gallery", "ad", "ugc"]).optional(), cursor }),
  get_visual_reference_image: z.strictObject({ ...read, reference_image_id: visualUuid, reference_content_hash: visualHash, iteration_id: visualUuid.optional() }),
  get_visual_identity: z.strictObject({ ...read, identity_id: visualUuid.optional(), version: z.number().int().positive().optional() }),
  save_visual_identity: z.strictObject({ ...write, identity_id: visualUuid.nullable().default(null), identity: visualIdentitySchema }),
  get_visual_generation_plan: z.strictObject({ ...read, plan_id: visualUuid.optional(), version: z.number().int().positive().optional(), shot_key: key.optional(), cursor }),
  save_visual_generation_plan: z.strictObject({ ...write, plan_id: visualUuid.nullable().default(null), plan: visualPlanSchema }),
  prepare_visual_iteration: z.strictObject({ ...write, plan_ref: visualRefSchema, shot_key: key, parent_asset_id: visualUuid.nullable().default(null),
    reference_asset_ids: ids.default([]), based_on_review_ids: ids.default([]), resolved_instruction: text.max(8000).nullable().default(null), source_system: z.enum(["chatgpt", "manual", "other"]), model: text.max(120).nullable().default(null) }),
  record_visual_iteration_result: z.strictObject({ ...write, iteration_id: visualUuid, state: z.enum(["failed", "abandoned"]), detail: text }),
  prepare_visual_asset_upload: z.strictObject({ ...write, iteration_id: visualUuid, mime_type: z.enum(["image/jpeg", "image/png", "image/webp"]), size_bytes: z.number().int().positive().max(VISUAL_LIMITS.uploadBytes) }),
  ingest_external_visual_asset: z.strictObject({ ...write, iteration_id: visualUuid, source: z.discriminatedUnion("type", [
    z.strictObject({ type: z.literal("remote_url"), url: z.string().url().max(4000).refine(v => new URL(v).protocol === "https:") }),
    z.strictObject({ type: z.literal("upload_ticket"), ticket_id: visualUuid }),
  ]), generated_at: z.string().datetime().nullable().default(null) }),
  ingest_chatgpt_visual_asset: z.strictObject({ ...write, iteration_id: visualUuid, file: chatgptVisualFileSchema, generated_at: z.string().datetime().nullable().default(null) }),
  get_visual_ingestion_status: z.strictObject({ ...read, operation_id: visualUuid }),
  bind_visual_asset: z.strictObject({ ...write, asset_id: visualUuid, bindings: z.array(z.strictObject({ target: visualTargetSchema, target_etag: visualHash.optional().default("0".repeat(64)) })).min(1).max(10) }),
  unbind_visual_asset: z.strictObject({ ...write, binding_ids: ids.min(1) }),
  list_visual_assets: z.strictObject({ ...read, shot_family: key.optional(), angle_id: visualUuid.optional(), review_status: z.enum(["generated", "in_review", "approved", "rejected"]).optional(), include_archived: z.boolean().default(false), cursor }),
  get_visual_reconciliation_context: z.strictObject({ ...read, plan_id: visualUuid, cursor }),
  save_visual_reconciliation: z.strictObject({ ...write, plan_id: visualUuid, plan: visualPlanSchema, resolutions: z.array(z.strictObject({ shot_key: key, action: z.enum(["retain", "replace", "remove"]), reason: text })).min(1).max(VISUAL_LIMITS.shots) }),
  get_visual_reuse_candidates: z.strictObject({ ...read, plan_ref: visualRefSchema, shot_key: key, cursor }),
  save_visual_binding_suggestions: z.strictObject({ ...write, asset_id: visualUuid, bindings: z.array(z.strictObject({ target: visualTargetSchema, target_etag: visualHash.optional().default("0".repeat(64)), reason: text })).min(1).max(10) }),
  get_visual_iteration_history: z.strictObject({ ...read, plan_id: visualUuid.optional(), shot_key: key.optional(), shot_family: key.optional(), cursor }),
  get_visual_comparison: z.strictObject({ ...read, asset_ids: ids.min(2).max(4) }),
} as const;
export type VisualTool = keyof typeof visualInputSchemas;
export const visualTools = Object.keys(visualInputSchemas) as VisualTool[];
export const visualDescriptions: Record<VisualTool, string> = {
  get_component_generation_context: "Lee producto vigente, hook primario, tarea editorial, contratos del tema, contenido vecino y destinos de imágenes por variante, slot y posición. Incluye la valoración compartida editable de review-stars; no exige datos reales ni importación. Desarrolla una PDP con ficha resumida y cuerpo argumental, reforzando la transformación central desde escenas y explicaciones específicas sin duplicación literal. No genera, guarda ni publica.",
  get_pdp_completion_report: "Audita todos los componentes y variantes vigentes: contenido ausente o inválido, imágenes elegidas y faltantes, medios específicos y secciones ocultas o descartadas. No certifica alineación semántica ni sustituye la preparación de publicación.",
  record_visual_transfer_event: "Registra un evento técnico del cliente sin cambiar revisiones, aprobación ni demostrar que el generador recibió la referencia. No envíes URLs ni tokens.",
  get_visual_transfer_history: "Lee los últimos 50 eventos de transferencia, separando reportes del cliente de resultados del servidor. No confirma uso de referencia por el generador.",
  ingest_chatgpt_visual_asset: "Guarda un archivo ya generado o adjunto al chat: adjúntalo al parámetro nativo file; ChatGPT entrega download_url y file_id. No llames al generador para actualizar la PDP con imágenes existentes. Conserva el ID opaco del host sin reconstruirlo ni cambiarlo. DropFlex descarga los bytes y los copia a Storage con la iteración preparada. Consulta get_visual_ingestion_status hasta succeeded antes de declarar guardado; luego asigna el uso solicitado con bind_visual_asset. La imagen queda disponible al guardar; no publica.",
  get_visual_reference_image: "Entrega la imagen base como contenido de imagen MCP, con ID y hash verificados. Úsala si falta el adjunto canónico o cambió el producto, ID o hash; reutiliza un archivo ya adjunto que coincida, sin repetir la tarjeta ni otro clic. En ChatGPT, si muestra la tarjeta y falta el adjunto, termina el turno indicando Pulsa Usar referencia y continuar para seguir. No llames más herramientas ni declares el archivo inaccesible antes del clic; inspecciona y retoma el pedido en el nuevo turno con el archivo. Pasa la imagen como entrada real del generador; una URL o descripción no basta. Si el cliente no puede inspeccionarla o usarla como entrada, pide adjuntar la original manualmente una sola vez y detén esa toma. No llama a proveedores.",
  get_visual_generation_context: "Lee contexto visual, referencia canónica, contratos, destinos y dirección de galería: solución al problema, beneficios y antes/después con la misma dirección de arte vigente. DropFlex no genera.",
  get_visual_identity: "Lee identidad visual vigente o histórica y sus restricciones.", save_visual_identity: "Guarda identidad física vigente con su referencia. No requiere aprobación ni cambia la foto base. La concurrencia se resuelve internamente.",
  get_visual_generation_plan: "Recupera el plan y las tomas vigentes para continuar la producción visual solicitada.", save_visual_generation_plan: "Guarda objetivo, beneficio, escena, resultado y copy de cada toma y la dirección de arte común en visual_system. La galería desarrolla la solución al problema y antes/después pertinentes. Sin aprobación adicional; conserva archivos y usos elegidos, no llama a proveedores.",
  prepare_visual_iteration: "Registra toma, referencias e instrucción para generar externamente o importar un archivo existente. Devuelve referencias temporales; no despacha generación ni exige regenerar el archivo que se va a guardar.",
  record_visual_iteration_result: "Registra un intento externo fallido o abandonado sin inventar gasto ni reintentar.",
  prepare_visual_asset_upload: "Prepara una URL firmada de subida para los bytes del chat; luego confirma con ingest_external_visual_asset.",
  ingest_external_visual_asset: "Copia y optimiza una imagen externa con su procedencia; acepta HTTPS o ticket de subida. La pieza queda disponible al guardar; no publica.",
  get_visual_ingestion_status: "Lee estado y resultado persistido de la ingestión, sin llamar al generador.", bind_visual_asset: "Asigna y selecciona usos de una pieza existente; valida archivo, destino y formato sin aprobar identidad, plan o binding ni reconciliar procedencia. No publica ni lanza campañas.",
  unbind_visual_asset: "Quita usos por decisión explícita con concurrencia interna. No retira lo publicado.", list_visual_assets: "Lista piezas disponibles, seleccionadas o descartadas y su procedencia con paginación consistente.",
  get_visual_reconciliation_context: "Compatibilidad: consulta procedencia y destinos de un plan. Cambiar contexto o estrategia no obliga a reconciliar ni impide usar un archivo seleccionado.", save_visual_reconciliation: "Compatibilidad: guarda cambios explícitos de tomas y procedencia de un plan. Es opcional; guardar o seleccionar contenido no requiere reconciliación.",
  get_visual_reuse_candidates: "Busca candidatos por familia, identidad y destino, explicando incompatibilidades; no selecciona automáticamente.",
  save_visual_binding_suggestions: "Guarda y selecciona usos de reutilización justificados con validación de archivo, destino y formato.",
  get_visual_iteration_history: "Recupera iteraciones, padres, instrucciones, fallos y feedback históricos.", get_visual_comparison: "Compara vistas previas, procedencia y decisiones de uso sin puntajes IA ni aprobaciones obligatorias.",
};
export const visualRecordSchema = z.object({ id: visualUuid, kind: z.enum(["identity", "plan", "iteration", "asset", "binding", "review"]), version: z.number().int().positive(),
  etag: visualHash, status: z.string(), payload: z.record(z.string(), z.unknown()), created_at: z.string(), updated_at: z.string() });
export type VisualRecord = z.infer<typeof visualRecordSchema>;
export type VisualRef = z.infer<typeof visualRefSchema>;
export type VisualShot = z.infer<typeof visualShotSchema>;
export type VisualPlan = z.infer<typeof visualPlanSchema>;
export type VisualIdentity = z.infer<typeof visualIdentitySchema>;
export type VisualDependency = z.infer<typeof visualDependencySchema>;
export type VisualValidity = z.infer<typeof visualValiditySchema>;
export type VisualTarget = z.infer<typeof visualTargetSchema>;
export const visualReviewInput = z.strictObject({ ...write, record_id: visualUuid, decision: z.enum(["approve", "reject", "reopen", "archive", "select", "unselect"]),
  reason: z.string().trim().max(2000).default(""), tags: z.array(z.enum(["wrong_product_shape", "wrong_color", "too_fake", "too_dirty", "bad_composition", "bad_text", "bad_reference_fidelity", "good_product_fidelity", "good_demo", "good_composition"])).max(10).default([]) });

const visualFileView = z.object({ id: visualUuid, bucket: z.string(), storage_path: z.string(), mime_type: z.string(), width: z.number().positive(), height: z.number().positive(), size_bytes: z.number().positive(), sha256: visualHash, url: z.string().url() });
const visualRecordViewSchema = visualRecordSchema.extend({ validity: visualValiditySchema, readiness: visualReadinessSchema.optional(), reviews: z.array(visualRecordSchema).max(10), file: visualFileView.optional(), shot_validity: z.record(z.string(), visualValiditySchema).optional() });
const canonicalView = z.object({ id: visualUuid, storage_path: z.string().nullable(), url: z.string().url().nullable(), mime_type: z.string().nullable(), is_base: z.boolean(),
  content_hash: visualHash.nullable().optional(), width: z.number().positive().optional(), height: z.number().positive().optional(), expires_at: z.string().datetime({ offset: true }).optional() }).nullable();
const targetView = z.strictObject({ key: z.string(), etag: visualHash, value: z.strictObject({ target: visualTargetSchema }) });
const uploadView = z.strictObject({ url: z.string().url(), token: z.string(), path: z.string(), mime_type: z.enum(["image/jpeg", "image/png", "image/webp"]), size_bytes: z.number().positive().max(VISUAL_LIMITS.uploadBytes), protocol: z.literal("supabase_signed_upload"), expires_at: z.string().datetime({ offset: true }) });
const operationView = { operation_id: visualUuid, kind: z.enum(["upload", "ingest"]), iteration_id: visualUuid, state: z.enum(["pending", "processing", "succeeded", "failed"]), expires_at: z.string().datetime({ offset: true }),
  result: z.strictObject({ asset_id: visualUuid, file_id: visualUuid, revision: z.number().int().nonnegative() }).nullable(), error: z.string().nullable() };
const commonVisualOutput = { etag: visualHash, dependency_stamp: visualHash };
const pdpTemplate = z.strictObject({ body_order: z.array(z.string()), gallery_roles: z.array(z.string()) });
const pageFields = { total: z.number().int().nonnegative(), next_cursor: z.string().nullable() };
const visualPage = <T extends z.ZodType>(item: T) => z.strictObject({ items: z.array(item).max(VISUAL_LIMITS.pageSize), ...pageFields });
export function visualOutputs<E extends z.ZodType>(error: E) {
  const envelope = <T extends z.ZodType>(data: T) => z.union([z.strictObject({ ok: z.literal(false), request_id: visualUuid, error }), z.strictObject({ ok: z.literal(true), request_id: visualUuid, product_id: visualUuid, revision: z.number().int().nonnegative(), data })]);
  const write = envelope(z.strictObject({ ...commonVisualOutput, applied: z.boolean(), dry_run: z.boolean(), records: z.array(visualRecordSchema).max(40), operation_id: visualUuid.nullable().optional(),
    canonical_reference: canonicalView.optional(), upload: uploadView.optional(), ...Object.fromEntries(Object.entries(operationView).filter(([k]) => k !== "operation_id").map(([k, v]) => [k, v.optional()])) }));
  const plans = envelope(z.strictObject({ ...commonVisualOutput, current: visualRecordViewSchema.nullable(), shots: visualPage(z.looseObject({ shot_key: z.string(), validity: visualValiditySchema })), identity: visualRecordSchema.nullable(), canonical_reference: canonicalView,
    assets: z.array(visualRecordViewSchema).max(3), items: z.array(z.strictObject({ id: visualUuid, version: z.number().int().positive(), etag: visualHash, name: z.string(), status: z.string() })).max(VISUAL_LIMITS.plans) }));
  return {
    get_component_generation_context: envelope(z.strictObject({ ...commonVisualOutput, template: pdpTemplate, product: z.unknown(), context: z.unknown(), pricing: z.unknown(), policies: z.unknown(), selected_strategy: z.unknown(), primary_direction: z.unknown(), evidence_context: z.unknown(), component: z.unknown(), current: z.unknown(), other_arguments: z.array(z.unknown()), rating_source: z.unknown(), canonical_reference: canonicalView, targets: z.array(z.unknown()), available_images: z.array(z.unknown()), available_reviews: z.array(z.unknown()), media: z.unknown(), instructions: z.array(z.string()) })),
    get_pdp_completion_report: envelope(z.strictObject({ ...commonVisualOutput, template: pdpTemplate, primary_direction: z.unknown(), canonical_reference: canonicalView, components: visualPage(z.unknown()), summary: z.unknown(), limitations: z.array(z.string()) })),
    record_visual_transfer_event: envelope(z.strictObject({ event_id: visualUuid, recorded: z.boolean() })),
    get_visual_transfer_history: envelope(z.strictObject({ events: z.array(visualTransferEventSchema.extend({ reported_by: z.enum(["widget", "server"]), created_at: z.string() })).max(50) })),
    get_visual_reference_image: envelope(z.strictObject({ ...commonVisualOutput, canonical_reference: canonicalView.unwrap(),
      image: z.strictObject({ mime_type: z.enum(["image/jpeg", "image/png", "image/webp"]), width: z.number().int().positive(), height: z.number().int().positive(), content_hash: visualHash, derived: z.boolean(), delivery: z.literal("mcp_image_content") }),
      next_action: z.string() })),
    get_visual_generation_context: envelope(z.strictObject({ ...commonVisualOutput, product: z.unknown(), context: z.unknown(), pricing: z.unknown(), policies: z.unknown(), selected_strategy: z.unknown(), canonical_reference: canonicalView,
      identity: visualRecordSchema.nullable(), context_records: visualPage(z.strictObject({ kind: z.string(), value: z.unknown() })), targets: z.array(targetView).max(50), capabilities: z.strictObject({ generation: z.literal("external_only"), ingestion: z.array(z.enum(["remote_url", "upload_ticket", "chatgpt_file"])), approval: z.literal("automatic_on_mcp_save"), reuse: z.boolean(), max_upload_bytes: z.number(), max_pixels: z.number(), max_plans: z.number(), max_shots: z.number(), max_assets: z.number() }), next_steps: z.array(z.string()) })),
    get_visual_identity: plans, get_visual_generation_plan: plans,
    save_visual_identity: write, save_visual_generation_plan: write, prepare_visual_iteration: write, record_visual_iteration_result: write, prepare_visual_asset_upload: write, ingest_external_visual_asset: write, ingest_chatgpt_visual_asset: write,
    bind_visual_asset: write, unbind_visual_asset: write, save_visual_reconciliation: write, save_visual_binding_suggestions: write,
    get_visual_ingestion_status: envelope(z.strictObject({ ...commonVisualOutput, ...operationView })),
    list_visual_assets: envelope(z.strictObject({ ...commonVisualOutput, items: z.array(visualRecordViewSchema).max(VISUAL_LIMITS.pageSize), ...pageFields })),
    get_visual_reconciliation_context: envelope(z.strictObject({ ...commonVisualOutput, plan: visualRecordSchema, readiness: visualReadinessSchema, shots: z.array(z.strictObject({ shot_key: z.string(), validity: visualValiditySchema })).max(VISUAL_LIMITS.shots), bindings: visualPage(visualRecordSchema.extend({ validity: visualValiditySchema })), identity: z.array(visualRecordSchema) })),
    get_visual_reuse_candidates: envelope(z.strictObject({ ...commonVisualOutput, ...pageFields, items: z.array(visualRecordViewSchema.extend({ reuse: z.strictObject({ compatible: z.boolean(), reasons: z.array(z.string()), transformation: z.literal("crop").nullable() }) })).max(VISUAL_LIMITS.pageSize) })),
    get_visual_iteration_history: envelope(z.strictObject({ ...commonVisualOutput, ...pageFields, items: z.array(visualRecordSchema.extend({ reviews: z.array(visualRecordSchema) })).max(VISUAL_LIMITS.pageSize) })),
    get_visual_comparison: envelope(z.strictObject({ ...commonVisualOutput, items: z.array(visualRecordViewSchema).min(2).max(4) })),
  };
}
