import { storefrontIconCommand } from "./storefront-icon-service";
import { storefrontIconTools } from "./storefront-icon-schemas";
import type { StorefrontIconRepository } from "./repository";
import { carouselTools } from "./carousel-schemas";
import { createCarouselExecutor } from "./carousel-service";
import type { CarouselRepository } from "./repository";
import { serverRevision } from "./current-content";
import { shopifyAutomationTools } from "./shopify-automation-schemas";
import { createShopifyAutomationExecutor } from "./shopify-automation";
import { reviewVisualRecord } from "./visual-service";
import type { ShopifyAutomationRepository } from "./repository";
import { visualTools } from "./visual-schemas";
import { createVisualExecutor } from "./visual-service";
import type { VisualRepository } from "./repository";
import { createPersuasionExecutor } from "./persuasion-service";
import { persuasionTools } from "./persuasion-schemas";
import { persuasionEnabled } from "./persuasion-flags";
import type { PersuasionRepository } from "./repository";
import { createGalleryGenerationExecutor } from "./gallery-generation-service";
import type { GalleryGenerationRepository } from "./repository";
import { learningTools } from "./learning-schemas";
import { createLearningExecutor } from "./learning-service";
import type { LearningRepository } from "./repository";
import { contentTools } from "./content-schemas";
import { createContentExecutor } from "./content-service";
import type { ContentRepository } from "./repository";
import "server-only";
import { randomUUID } from "node:crypto";
import { commandHash } from "./concurrency";
import { cursorBinding, verifyContextCursor } from "./context-cursor";
import { ProductIntelligenceError } from "./errors";
import { boundedResult, graphMutationResult, graphRecords, mutationContext, parseKnowledgeRead, prepareStrategy, strategyResponse } from "./knowledge";
import { knowledgeContextResponse } from "./knowledge-context";
import type { DomainExecutor } from "./mcp";
import { prepareAnalysisMutation, preparePatchMutation, prepareResearchMutation } from "./mutations";
import type { DelegatedIdentity } from "./oauth";
import { requireScopes, toolScopes } from "./policy";
import { contextAccess, type KnowledgeRepository, type ProductListRepository } from "./repository";
import { createContextExecutor } from "./service";
import { parseToolInput, parseToolOutput } from "./validation";
import { createLandingExecutor } from "./landing-service";
import { createPackLabelsExecutor } from "./pack-labels-service";
import type { PackLabelsRepository } from "./repository";
import { createUgcExecutor } from "./ugc-service";
import { checkUgcTiming } from "./ugc-timing";
import { parseContextRead } from "./context";
import type { UgcRepository } from "./repository";
import type { LandingRepository } from "./repository";

export const PERSISTED_INTELLIGENCE_TOOLS = [...storefrontIconTools, ...carouselTools, ...shopifyAutomationTools, "list_products", ...visualTools, ...persuasionTools, ...contentTools, ...learningTools, "generate_gallery_images", "get_gallery_generation_status","get_product_context", "save_product_context", "save_product_analysis", "patch_product_analysis", "save_research", "set_product_strategy", "get_product_strategy", "get_landing_content", "save_landing_content", "get_pack_labels", "save_pack_labels", "get_ugc_content", "validate_ugc_script_timing", "save_ugc_content", "generate_ugc", "get_generation_status", "get_ugc_montage"] as const;
/** Adaptador común para UI/MCP. Los textos se guardan sin IA; generate_ugc encola renders con permiso explícito. */
export function createProductIntelligenceExecutor(repository: KnowledgeRepository & Partial<StorefrontIconRepository & CarouselRepository & ProductListRepository & LandingRepository & PackLabelsRepository & UgcRepository & ContentRepository & LearningRepository & GalleryGenerationRepository & PersuasionRepository & VisualRepository & ShopifyAutomationRepository>, identity?: DelegatedIdentity, cursorSecret = process.env.OAUTH_STATE_SECRET ?? "", wakeUgc?: (id: string) => void, wakeGallery?: (id: string) => void, wakeVisual?: (id: string) => void, wakePublish?: (id: string) => void): DomainExecutor {
  const context = createContextExecutor(repository, identity);
  return async (principal, command, signal) => {
    command = { ...command, input: parseToolInput(command.tool, command.input) } as typeof command;
    requireScopes(principal, toolScopes[command.tool]);
    if (command.tool === "get_storefront_icon" || command.tool === "save_storefront_icon") {
      if (!repository.storefrontIcon) throw new ProductIntelligenceError("EXECUTION_NOT_READY", "Falta la migración del ícono de tienda.");
      return storefrontIconCommand(repository as StorefrontIconRepository, principal, command, signal, identity);
    }
    if (carouselTools.includes(command.tool as typeof carouselTools[number])) {
      if (!repository.loadCarousel || !repository.commitCarousel) throw new ProductIntelligenceError("EXECUTION_NOT_READY", "Falta la migración de carruseles.");
      return createCarouselExecutor(repository as CarouselRepository, identity)(principal, command, signal);
    }
    if (command.tool === "validate_ugc_script_timing") {
      // La lectura común verifica dueño y grant vigente, sin pedir contexto completo ni guardar la propuesta.
      const input = command.input;
      const read = parseContextRead(await repository.loadKnowledge({ p_access: contextAccess(principal, identity), p_product_id: input.product_id }, signal));
      return parseToolOutput(command.tool, { ok: true, product_id: input.product_id, revision: read.current_revision, request_id: randomUUID(), data: checkUgcTiming(input) });
    }
    if (command.tool === "review_visual_record") {
      if (!repository.loadVisual || !repository.commitVisual || !repository.visualOperation) throw new ProductIntelligenceError("EXECUTION_NOT_READY", "Falta la migración visual.");
      return reviewVisualRecord(repository as VisualRepository, principal, command.input, signal, identity, true);
    }
    if (shopifyAutomationTools.includes(command.tool as typeof shopifyAutomationTools[number])) {
      if (!repository.shopifyAutomation) throw new ProductIntelligenceError("EXECUTION_NOT_READY", "Falta la migración de publicación automática.");
      return createShopifyAutomationExecutor(repository as ShopifyAutomationRepository, identity, wakePublish)(principal, command, signal);
    }
    if (visualTools.includes(command.tool as typeof visualTools[number])) {
      if (!repository.loadVisual || !repository.commitVisual || !repository.visualOperation) throw new ProductIntelligenceError("EXECUTION_NOT_READY", "Falta la migración de producción visual.");
      return createVisualExecutor(repository as VisualRepository, identity, wakeVisual, cursorSecret)(principal, command, signal);
    }
    if (command.tool === "list_products") {
      if (!repository.listProducts) throw new ProductIntelligenceError("EXECUTION_NOT_READY", "Falta la migración del listado de productos.");
      const input = parseToolInput(command.tool, command.input);
      const data = await repository.listProducts({ p_access: contextAccess(principal, identity), p_page_size: input.page_size,
        p_cursor: input.cursor ?? null, p_include_upsell: input.include_upsell }, signal);
      return parseToolOutput(command.tool, { ok: true, request_id: randomUUID(), data });
    }
    if (persuasionTools.includes(command.tool as typeof persuasionTools[number])) {
      if ((!persuasionEnabled() && command.tool !== "get_component_catalog") || !repository.loadPersuasion || !repository.commitPersuasion) throw new ProductIntelligenceError("EXECUTION_NOT_READY", "La planificación de páginas aún no está habilitada.");
      return createPersuasionExecutor(repository as PersuasionRepository, identity)(principal, command, signal);
    }
    if (command.tool === "generate_gallery_images" || command.tool === "get_gallery_generation_status") {
      if (!repository.loadGalleryGeneration || !repository.enqueueGalleryGeneration || !repository.loadContent) throw new ProductIntelligenceError("EXECUTION_NOT_READY", "Falta la migración de render de galería.");
      return createGalleryGenerationExecutor(repository as GalleryGenerationRepository & ContentRepository & KnowledgeRepository, identity, wakeGallery)(principal, command, signal);
    }
    if (learningTools.includes(command.tool as typeof learningTools[number])) {
      if (!repository.loadPerformance || !repository.loadLearning || !repository.commitLearning) throw new ProductIntelligenceError("EXECUTION_NOT_READY", "Falta la migración de aprendizajes.");
      return createLearningExecutor(repository as LearningRepository, identity)(principal, command, signal);
    }
    if (contentTools.includes(command.tool as typeof contentTools[number])) {
      if (!repository.loadContent || !repository.commitContent) throw new ProductIntelligenceError("EXECUTION_NOT_READY", "Falta la migración de contenido.");
      return createContentExecutor(repository as KnowledgeRepository & ContentRepository, identity)(principal, command, signal);
    }
    if (["get_ugc_content", "save_ugc_content", "generate_ugc", "get_generation_status", "get_ugc_montage"].includes(command.tool)) {
      if (!repository.loadUgc || !repository.commitUgc) throw new ProductIntelligenceError("EXECUTION_NOT_READY", "Falta el repositorio UGC.");
      return createUgcExecutor(repository as KnowledgeRepository & UgcRepository, identity, wakeUgc)(principal, command, signal);
    }
    if (command.tool === "get_pack_labels" || command.tool === "save_pack_labels") {
      if (!repository.loadPackLabels || !repository.commitPackLabels) throw new ProductIntelligenceError("EXECUTION_NOT_READY", "Falta el repositorio de etiquetas de packs.");
      return createPackLabelsExecutor(repository as PackLabelsRepository, identity)(principal, command, signal);
    }
    if (command.tool === "get_landing_content" || command.tool === "save_landing_content") {
      if (!repository.loadLanding || !repository.commitLanding) throw new ProductIntelligenceError("EXECUTION_NOT_READY", "Falta el repositorio de contenido de página.");
      return createLandingExecutor(repository as KnowledgeRepository & LandingRepository, identity)(principal, command, signal);
    }
    if (command.tool === "save_product_context") return context(principal, command, signal);
    const access = contextAccess(principal, identity);
    if (command.tool === "get_product_context") {
      const input = parseToolInput(command.tool, command.input);
      if (input.include?.includes("performance")) requireScopes(principal, ["performance:read"]);
      const cursor = input.cursor ? verifyContextCursor(input.cursor, cursorBinding(principal, input), cursorSecret) : undefined;
      const raw = await repository.loadKnowledge({ p_access: access, p_product_id: input.product_id, p_revision: cursor?.revision ?? input.at_revision ?? null,
        p_performance: input.include?.includes("performance") ?? false }, signal);
      return parseToolOutput(command.tool, knowledgeContextResponse(parseKnowledgeRead(raw, principal, input.product_id), input, principal, randomUUID(), cursorSecret, cursor));
    }
    if (command.tool === "get_product_strategy") {
      const input = parseToolInput(command.tool, command.input);
      const read = parseKnowledgeRead(await repository.loadKnowledge({ p_access: access, p_product_id: input.product_id, p_strategy_id: input.strategy_id ?? null }, signal), principal, input.product_id);
      const version = input.strategy_id ? read.requestedStrategy : read.strategy;
      return parseToolOutput(command.tool, boundedResult({ ok: true, product_id: input.product_id, revision: read.current_revision, request_id: randomUUID(),
        data: version ? strategyResponse(version, read, input.product_id, input.include) : null,
        warnings: version ? [] : [{ code: "NO_SELECTED_STRATEGY", message: "Elige una estrategia antes de iniciar la generación.", field: "strategy" }] }));
    }
    if (command.tool !== "save_product_analysis" && command.tool !== "patch_product_analysis" && command.tool !== "save_research" && command.tool !== "set_product_strategy") {
      throw new ProductIntelligenceError("EXECUTION_NOT_READY", "Esta operación todavía está en implementación.");
    }
    const tool = command.tool;
    const input = parseToolInput(tool, command.input), hash = commandHash(tool, input);
    const raw = await repository.loadKnowledge({ p_access: access, p_product_id: input.product_id, p_tool: tool,
      p_key: input.idempotency_key, p_hash: hash, p_dry_run: input.dry_run,
      ...(tool === "set_product_strategy" && "strategy_id" in input ? { p_strategy_id: input.strategy_id } : {}) }, signal);
    if (raw && typeof raw === "object" && "replay" in raw) return parseToolOutput(tool, raw.replay);
    const read = parseKnowledgeRead(raw, principal, input.product_id), requestId = randomUUID();
    const common = { p_access: access, p_product_id: input.product_id, p_expected_revision: serverRevision(input.expected_revision, read.current_revision),
      p_stamp: read.stamp, p_tool: tool, p_key: input.idempotency_key, p_hash: hash, p_dry_run: input.dry_run };
    if (tool === "set_product_strategy") {
      const prepared = prepareStrategy(read, parseToolInput(tool, command.input), principal, requestId, randomUUID());
      const result = boundedResult(parseToolOutput(tool, prepared.result));
      return parseToolOutput(tool, await repository.commitKnowledge({ ...common, p_graph: null, p_notes: null, p_reviewed_ids: [],
        p_strategy: prepared.strategy, p_archive: prepared.archive, p_result: result }, signal));
    }
    const mutation = mutationContext(read, principal, input.product_id, randomUUID);
    const prepared = tool === "save_product_analysis" ? prepareAnalysisMutation(mutation, parseToolInput(tool, command.input)) :
      tool === "save_research" ? prepareResearchMutation(mutation, parseToolInput(tool, command.input)) : preparePatchMutation(mutation, parseToolInput(tool, command.input));
    const result = boundedResult(parseToolOutput(tool, graphMutationResult(read, prepared, input.product_id, requestId, mutation.pricing)));
    const newFacts = prepared.graph.Fact.filter(({ value }) => !read.graph.Fact.some((row) => row.value.id === value.id));
    let newFactIndex = 0;
    const reviewedIds = tool === "save_research" ? parseToolInput(tool, command.input).facts?.flatMap((fact) => {
      const id = "id" in fact ? fact.id : newFacts[newFactIndex++].value.id;
      return fact.reason?.trim() ? [id] : [];
    }) ?? [] : [];
    return parseToolOutput(tool, await repository.commitKnowledge({ ...common, p_graph: graphRecords(prepared.graph), p_notes: prepared.methodologicalNotes,
      p_reviewed_ids: reviewedIds, p_strategy: null, p_archive: null, p_result: result }, signal));
  };
}
