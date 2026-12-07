import { describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { jsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/types.js";
import Ajv2020 from "ajv/dist/2020";
import addFormats from "ajv-formats";
import { createProductIntelligenceServer, publishedSchemas, type DomainExecutor } from "./mcp";
import { examplesFixture, principalFixture, requestFixture } from "./test-fixtures";
import { ProductIntelligenceError } from "./errors";
import { inputSchemas } from "./schemas";
import { PI_LIMITS } from "./validation";
import { attachToolImage } from "./tool-media";
import { referenceImageContent } from "./visual-reference";
import sharp from "sharp";
import { VISUAL_REFERENCE_UI } from "./visual-reference-widget";
import { createUgcExecutor } from "./ugc-service";
import { ugcInputFixture } from "./ugc-fixtures";
import { parseToolInput } from "./validation";
import { createProductIntelligenceExecutor, PERSISTED_INTELLIGENCE_TOOLS } from "./knowledge-service";

const validators = (): jsonSchemaValidator => {
  const ajv = new Ajv2020({ strict: false }); addFormats(ajv);
  return { getValidator<T>(schema: object) {
    const validate = ajv.compile(schema);
    return (input: unknown) => validate(input) ? { valid: true as const, data: input as T, errorMessage: undefined } : { valid: false as const, data: undefined, errorMessage: ajv.errorsText(validate.errors) };
  } };
};
async function connect(execute: DomainExecutor, userId = "merchant-a", requestTimeoutMs?: number, availableTools?: readonly (keyof typeof inputSchemas)[]) {
  const server = createProductIntelligenceServer({ ...principalFixture(), userId }, execute, { requestTimeoutMs, availableTools });
  const client = new Client({ name: "pi-local-test", version: "1" }, { jsonSchemaValidator: validators() });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport); await client.connect(clientTransport);
  return { server, client, close: async () => { await client.close(); await server.close(); } };
}

describe("PI · protocolo MCP oficial", () => {
  it("descubre y guarda el ícono de Comunidad y cintas por el protocolo MCP", async () => {
    const product = "00000000-0000-4000-8000-000000000001";
    let icon: string | null = null;
    const storefrontIcon = vi.fn(async (args: Record<string, unknown>) => {
      if (args.p_key) icon = args.p_icon as string | null;
      return { ok: true, request_id: product, product_id: product, revision: 0, data: { icon, dry_run: false } };
    });
    const execute = createProductIntelligenceExecutor({ storefrontIcon, load: vi.fn(), commit: vi.fn(), loadKnowledge: vi.fn(), commitKnowledge: vi.fn() });
    const session = await connect(execute, undefined, undefined, PERSISTED_INTELLIGENCE_TOOLS);
    try {
      const { tools } = await session.client.listTools();
      expect(tools.map(tool => tool.name)).toEqual(expect.arrayContaining(["get_storefront_icon", "save_storefront_icon"]));
      const saved = await session.client.callTool({ name: "save_storefront_icon", arguments: { product_id: product, icon: "paw" } });
      expect(saved).toMatchObject({ isError: false, structuredContent: { data: { icon: "paw" } } });
      const current = await session.client.callTool({ name: "get_storefront_icon", arguments: { product_id: product } });
      expect(current).toMatchObject({ isError: false, structuredContent: { data: { icon: "paw", options: expect.arrayContaining([{ key: "paw", label: "Huella" }]) } } });
      expect(storefrontIcon).toHaveBeenCalledWith(expect.objectContaining({ p_product_id: product, p_icon: "paw", p_hash: expect.stringMatching(/^[0-9a-f]{64}$/) }), expect.any(AbortSignal));
    } finally { await session.close(); }
  });
  it("devuelve el contrato UGC real por MCP y permite escribir ambos formatos", async () => {
    const input = ugcInputFixture();
    const repository = {
      loadUgc: vi.fn(async () => ({ revision: 64, stamp: "a".repeat(64), ugc_etag: "b".repeat(64), scripts: [], shots: [], operation: null })),
      commitUgc: vi.fn(), load: vi.fn(), commit: vi.fn(), loadKnowledge: vi.fn(), commitKnowledge: vi.fn(),
    };
    const session = await connect(createUgcExecutor(repository));
    try {
      const without = await session.client.callTool({ name: "get_ugc_content", arguments: { product_id: input.product_id } });
      expect(without).toMatchObject({ isError: false, structuredContent: { data: { contract: null } } });
      const result = await session.client.callTool({ name: "get_ugc_content", arguments: { product_id: input.product_id, include_contract: true } });
      expect(result.isError).toBe(false);
      const response = result.structuredContent as { data: { contract: Record<string, unknown> } };
      expect(result.content).toEqual([{ type: "text", text: JSON.stringify(response) }]);
      expect(Buffer.byteLength(JSON.stringify(result))).toBeLessThanOrEqual(PI_LIMITS.outputBytes);
      const validate = new Ajv2020({ strict: false, allErrors: true }).compile(response.data.contract);
      expect(validate(input.content), JSON.stringify(validate.errors)).toBe(true);
      if (input.content.format !== "ugc") throw new Error("La fixture debe ser UGC.");
      const { persona, character, ...shots } = input.content.plan;
      void persona; void character;
      const mascot = { ...input, content: { format: "mascot", lines: input.content.lines, plan: { ...shots,
        character: { body: "cloud", color: "soft mint green", face: "Round eyes", setting: "A desk" } } } };
      expect(validate(mascot.content), JSON.stringify(validate.errors)).toBe(true);
      expect(() => parseToolInput("save_ugc_content", mascot)).not.toThrow();
      expect(repository.commitUgc).not.toHaveBeenCalled();
    } finally { await session.close(); }
  });
  it("envía la referencia como imagen MCP sin duplicar base64 en JSON", async () => {
    const bytes = await sharp({ create: { width: 600, height: 600, channels: 3, background: "purple" } }).png().toBuffer();
    const image = await referenceImageContent(bytes), product = "00000000-0000-4000-8000-000000000001", reference = "00000000-0000-4000-8000-000000000002";
    const response = { ok: true, request_id: product, product_id: product, revision: 3, data: { etag: "a".repeat(64), dependency_stamp: "a".repeat(64),
      canonical_reference: { id: reference, storage_path: null, url: "https://example.test/base.png", mime_type: "image/png", is_base: true, content_hash: image.metadata.content_hash },
      image: image.metadata, next_action: "Adjunta la referencia." } };
    const session = await connect(async () => attachToolImage(response, image.content));
    try {
      const tools = await session.client.listTools();
      expect(tools.tools.find(tool => tool.name === "get_visual_reference_image")?._meta).toMatchObject({ ui: { resourceUri: VISUAL_REFERENCE_UI } });
      const ui = await session.client.readResource({ uri: VISUAL_REFERENCE_UI });
      expect(ui.contents[0]).toMatchObject({ mimeType: "text/html;profile=mcp-app" });
      const result = await session.client.callTool({ name: "get_visual_reference_image", arguments: { product_id: product, reference_image_id: reference, reference_content_hash: image.metadata.content_hash } });
      expect(result.isError).toBe(false);
      expect(result.structuredContent).toEqual(response);
      expect(result.content).toEqual([{ type: "text", text: JSON.stringify(response) }, image.content]);
      expect(JSON.stringify(result.structuredContent)).not.toContain(image.content.data);
      expect(Buffer.byteLength(JSON.stringify(result))).toBeLessThanOrEqual(PI_LIMITS.outputBytes);
      const textOnly = await connect(async () => structuredClone(response));
      try {
        const missing = await textOnly.client.callTool({ name: "get_visual_reference_image", arguments: { product_id: product, reference_image_id: reference, reference_content_hash: image.metadata.content_hash } });
        expect(missing).toMatchObject({ isError: true, structuredContent: { error: { code: "EXECUTION_NOT_READY" } } });
        expect(missing.content).toHaveLength(1);
      } finally { await textOnly.close(); }
      const oversized = await connect(async () => attachToolImage(response, { ...image.content, data: "x".repeat(PI_LIMITS.outputBytes) }));
      try {
        const rejected = await oversized.client.callTool({ name: "get_visual_reference_image", arguments: { product_id: product, reference_image_id: reference, reference_content_hash: image.metadata.content_hash } });
        expect(rejected).toMatchObject({ isError: true, structuredContent: { error: { code: "RESPONSE_TOO_LARGE" } } });
        expect(rejected.content).toHaveLength(1);
      } finally { await oversized.close(); }
    } finally { await session.close(); }
  });
  it("inicializa y descubre las tools disponibles con outputSchema, incluidas unions raíz", async () => {
    const session = await connect(async () => null);
    try {
      const tools = [];
      let cursor: string | undefined;
      let pages = 0;
      const actualPages: { names: string[]; cursor?: string }[] = [];
      do {
        const page = await session.client.listTools(cursor ? { cursor } : undefined);
        expect(Buffer.byteLength(JSON.stringify(page))).toBeLessThanOrEqual(PI_LIMITS.outputBytes);
        actualPages.push({ names: page.tools.map(tool => tool.name), cursor: page.nextCursor });
        tools.push(...page.tools); cursor = page.nextCursor; pages++;
      } while (cursor);
      expect(tools).toHaveLength(Object.keys(inputSchemas).length);
      // Algoritmo anterior como oráculo: mismos límites UTF-8, orden y cursores.
      const expectedPages = [];
      let index = 0;
      while (index < tools.length) {
        const page = [];
        while (index < tools.length && Buffer.byteLength(JSON.stringify({ tools: [...page, tools[index]], nextCursor: `pi-tools-v1:${index + 1}` })) <= PI_LIMITS.outputBytes) {
          page.push(tools[index++]);
        }
        expect(page.length).toBeGreaterThan(0);
        expectedPages.push({ names: page.map(tool => tool.name), cursor: index < tools.length ? `pi-tools-v1:${index}` : undefined });
      }
      expect(actualPages).toEqual(expectedPages);
      const native = tools.find(tool => tool.name === "ingest_chatgpt_visual_asset")!;
      expect(native._meta).toMatchObject({ "openai/fileParams": ["file"] });
      const file = native.inputSchema.properties?.file as { properties: Record<string, unknown>; required: string[] };
      expect(Object.keys(file.properties).sort()).toEqual(["download_url", "file_id", "file_name", "mime_type"]);
      expect(file.required.sort()).toEqual(["download_url", "file_id"]);
      expect(file.properties.file_id).not.toHaveProperty("pattern");
      expect(file.properties.mime_type).not.toHaveProperty("enum");
      expect(tools.find(tool => tool.name === "get_visual_reference_image")?._meta).toMatchObject({ "openai/widgetAccessible": true, ui: { visibility: ["model", "app"] } });
      expect(tools.find(tool => tool.name === "list_products")).toMatchObject({ annotations: { readOnlyHint: true, destructiveHint: false } });
      expect(tools.find(tool => tool.name === "save_visual_reconciliation")?._meta).toMatchObject({ "dropflex/deprecated": true, "dropflex/replacedBy": "save_visual_generation_plan" });
      expect(tools.map(tool => tool.name)).not.toContain("generate_landing");
      await expect(session.client.callTool({ name: "generate_landing", arguments: {} })).rejects.toThrow("no existe");
      expect(pages).toBeGreaterThan(1);
      for (const tool of tools) { expect(tool.inputSchema.type).toBe("object"); expect(tool.outputSchema?.type).toBe("object"); }
      expect(tools.find((tool) => tool.name === "generate_ugc")?.inputSchema.properties?.stage).toMatchObject({ enum: ["keyframes", "clips"] });
      expect(session.client.getServerVersion()?.name).toBe("dropflex-product-intelligence");
    } finally { await session.close(); }
  });
  it("aísla los contratos cacheados de modificaciones del cliente y de los exports", async () => {
    const first = await connect(async () => null), second = await connect(async () => null);
    try {
      const page = await first.client.listTools();
      const original = structuredClone(page.tools[0]);
      page.tools[0].inputSchema.type = "array" as "object";
      page.tools[0].annotations!.readOnlyHint = false;
      expect((await first.client.listTools()).tools[0]).toEqual(original);
      expect((await second.client.listTools()).tools[0]).toEqual(original);
      const exported = publishedSchemas();
      exported[original.name as keyof typeof exported].input.type = "array" as "object";
      expect((await second.client.listTools()).tools[0]).toEqual(original);
      expect(publishedSchemas()[original.name as keyof typeof exported].input).toEqual(original.inputSchema);
    } finally { await first.close(); await second.close(); }
  });
  it("rechaza cursores de discovery inválidos", async () => {
    const session = await connect(async () => null);
    try {
      await expect(session.client.listTools({ cursor: "foreign" })).rejects.toThrow("cursor");
      await expect(session.client.listTools({ cursor: `pi-tools-v1:${Object.keys(inputSchemas).length}` })).rejects.toThrow("cursor");
    } finally { await session.close(); }
  });
  it("la caché no amplía el catálogo disponible de otra petición", async () => {
    const full = await connect(async () => null);
    const execute = vi.fn<DomainExecutor>(async () => null);
    const restricted = await connect(execute, "merchant-b", undefined, ["get_product_context"]);
    try {
      await full.client.listTools();
      const page = await restricted.client.listTools();
      expect(page.tools.map(tool => tool.name)).toEqual(["get_product_context"]);
      expect(page.nextCursor).toBeUndefined();
      expect(await restricted.client.callTool({ name: "list_products", arguments: {} })).toMatchObject({ isError: true, structuredContent: { error: { code: "EXECUTION_NOT_READY" } } });
      expect(execute).not.toHaveBeenCalled();
    } finally { await full.close(); await restricted.close(); }
  });
  it("lista productos sin conocer un ID y rechaza identidad inyectada", async () => {
    const response = { ok: true, request_id: "00000000-0000-4000-8000-000000000001", data: {
      products: [{ product_id: "00000000-0000-4000-8000-000000000002", name: "Organizador", description: "Ordena tus útiles." }], next_cursor: null,
    } };
    const execute = vi.fn<DomainExecutor>(async () => response);
    const session = await connect(execute);
    try {
      const result = await session.client.callTool({ name: "list_products", arguments: {} });
      expect(result.structuredContent).toEqual(response);
      expect(result.isError).toBe(false);
      expect(execute.mock.calls[0][1]).toEqual({ tool: "list_products", input: { page_size: 20, include_upsell: false } });
      const injected = await session.client.callTool({ name: "list_products", arguments: { user_id: "another-merchant" } });
      expect(injected).toMatchObject({ isError: true, structuredContent: { error: { code: "VALIDATION_ERROR" } } });
      expect(execute).toHaveBeenCalledTimes(1);
    } finally { await session.close(); }
  });
  it("respuesta estructurada y texto JSON son idénticos; status es solo lectura", async () => {
    const response = examplesFixture.responses.find((entry) => entry.name === "script-complete-awaits-review")!.payload;
    const execute = vi.fn<DomainExecutor>(async () => response);
    const session = await connect(execute);
    try {
      const request = requestFixture("status-pure");
      const result = await session.client.callTool({ name: request.tool, arguments: request.payload as Record<string, unknown> });
      expect(result.structuredContent).toEqual(response);
      expect(result.isError).toBe(false);
      expect(result.content).toEqual([{ type: "text", text: JSON.stringify(response) }]);
      expect(execute).toHaveBeenCalledTimes(1);
      expect(execute.mock.calls[0][0].userId).toBe("merchant-a");
    } finally { await session.close(); }
  });
  it("errores de dominio/contrato usan isError y no ejecutan input inválido", async () => {
    const execute = vi.fn(async () => { throw new ProductIntelligenceError("REVISION_CONFLICT", "Relee.", { expected_revision: 5, current_revision: 6 }); });
    const session = await connect(execute);
    try {
      const request = requestFixture("patch-hook");
      const conflict = await session.client.callTool({ name: request.tool, arguments: request.payload as Record<string, unknown> });
      expect(conflict.isError).toBe(true);
      expect(conflict.structuredContent).toMatchObject({ ok: false, error: { code: "REVISION_CONFLICT" } });
      const invalid = await session.client.callTool({ name: request.tool, arguments: { tenant_id: "injected" } });
      expect(invalid.isError).toBe(true); expect(execute).toHaveBeenCalledTimes(1);
      expect(invalid.structuredContent).toMatchObject({ ok: false, error: { code: "VALIDATION_ERROR" } });
    } finally { await session.close(); }
  });
  it("dos conexiones mantienen principals y resultados aislados", async () => {
    const users: string[] = [];
    const execute: DomainExecutor = async (principal) => {
      users.push(principal.userId);
      return { ok: false, request_id: "00000000-0000-0000-0000-000000000001", error: { code: "NOT_FOUND", message: principal.userId, retryable: false, details: {} } };
    };
    const first = await connect(execute, "merchant-a"); const second = await connect(execute, "merchant-b");
    try {
      const request = { name: "get_product_context", arguments: { product_id: "00000000-0000-0000-0000-000000000001" } };
      const results = await Promise.all([first.client.callTool(request), second.client.callTool(request)]);
      expect(results[0].structuredContent).toMatchObject({ error: { message: "merchant-a" } });
      expect(results[1].structuredContent).toMatchObject({ error: { message: "merchant-b" } });
      expect(users).toEqual(["merchant-a", "merchant-b"]);
    } finally { await first.close(); await second.close(); }
  });
  it("no expone excepciones internas ni acepta output con campos secretos", async () => {
    const session = await connect(async () => ({ ok: true, secret_token: "sensitive" }));
    try {
      const result = await session.client.callTool({ name: "get_product_context", arguments: { product_id: "00000000-0000-0000-0000-000000000001" } });
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result)).not.toContain("sensitive");
    } finally { await session.close(); }
  });
  it("limita la espera y comunica cancelación al ejecutor", async () => {
    let executionSignal: AbortSignal | undefined;
    const session = await connect(async (_, __, signal) => {
      executionSignal = signal;
      return new Promise(() => { /* Simula un ejecutor que no responde. */ });
    }, "merchant-a", 5);
    try {
      const result = await session.client.callTool({ name: "get_product_context", arguments: { product_id: "00000000-0000-0000-0000-000000000001" } });
      expect(result.isError).toBe(true);
      expect(result.structuredContent).toMatchObject({ error: { retryable: true } });
      expect(executionSignal?.aborted).toBe(true);
    } finally { await session.close(); }
  });
  it("incluye la duplicación textual en el presupuesto de la respuesta MCP", async () => {
    const response = structuredClone(examplesFixture.responses.find((entry) => entry.name === "script-complete-awaits-review")!.payload);
    response.warnings = Array.from({ length: 12 }, (_, index) => ({ code: `fixture_${index}`, message: "x".repeat(6000), field: null }));
    expect(Buffer.byteLength(JSON.stringify(response))).toBeLessThan(PI_LIMITS.outputBytes);
    const session = await connect(async () => response);
    try {
      const request = requestFixture("status-pure");
      const result = await session.client.callTool({ name: request.tool, arguments: request.payload as Record<string, unknown> });
      expect(result.isError).toBe(true);
      expect(result.structuredContent).toMatchObject({ error: { code: "RESPONSE_TOO_LARGE" } });
      expect(Buffer.byteLength(JSON.stringify(result))).toBeLessThanOrEqual(PI_LIMITS.outputBytes);
    } finally { await session.close(); }
  });
});
