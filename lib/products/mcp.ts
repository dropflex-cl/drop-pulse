import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema, ErrorCode, ListResourcesRequestSchema, ListToolsRequestSchema,
  McpError, ReadResourceRequestSchema, type CallToolResult, type Tool,
} from "@modelcontextprotocol/sdk/types.js";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import type { PostgrestError, PostgrestSingleResponse } from "@supabase/supabase-js";
import { z } from "zod";
import schema from "@/docs/product.json";
import { reviewImportMessages, reviewImportSchema, ReviewImportError, type ReviewImportInput, type ReviewImportJob } from "@/lib/reviews/contract";
import { GalleryImageError, galleryImageMaxBytes, galleryImageTypes, type prepareProductImageUpload, type ProductGalleryDocument } from "./media";
import { evaluatePricing, pricingDefaults, pricingSettingsSchema, readSavedPricing, type PricingSettings, type ProductPricingContext } from "./pricing";

const productSchema = Object.fromEntries(
  Object.entries(schema).filter(([key]) => key !== "examples" && !key.startsWith("x-")),
);
const schemaUri = "dropflex://products/schema";
const ajv = new Ajv2020({ strict: false, allErrors: true, multipleOfPrecision: 8 });
addFormats(ajv);
const validateProduct = ajv.compile(productSchema);
const productIdSchema = z.uuid().describe("UUID del producto en DropFlex.");
const listProductsSchema = z.strictObject({
  page_size: z.number().int().min(1).max(50).default(20),
  cursor: productIdSchema.optional().describe("next_cursor de la página anterior. Omítelo para empezar."),
});
const getReviewImportSchema = z.strictObject({ product_id: productIdSchema });
const imageUploadSchema = z.strictObject({
  product_id: productIdSchema,
  mime_type: z.enum(galleryImageTypes),
  size_bytes: z.number().int().min(1).max(galleryImageMaxBytes).describe("Tamaño real del archivo en bytes."),
});
const pricingInputSchema = pricingSettingsSchema.partial().required({ unit_cost: true });
const getPricingSchema = z.strictObject({
  product_id: productIdSchema,
  pricing: pricingInputSchema.optional().describe("Inclúyelo para calcular una vista previa. Pregunta primero al usuario el precio que paga al proveedor por unidad."),
});
const savePricingSchema = z.strictObject({
  product_id: productIdSchema,
  expected_updated_at: z.iso.datetime({ offset: true }).describe("Revisión devuelta por get_product_pricing."),
  pricing: pricingInputSchema,
});

const tools: Tool[] = [
  {
    name: "save_product",
    description: "Crea un producto con su documento completo o reemplaza uno existente. Consulta dropflex://products/schema. Para reemplazar, usa el updated_at de get_product como expected_updated_at. Conserva los campos y secciones editables que quieras mantener. Para modificar el plan de precios usa save_product_pricing. La escritura es atómica en DropFlex.",
    inputSchema: {
      type: "object",
      properties: {
        product: {
          type: "object",
          description: "Documento completo según el recurso dropflex://products/schema. El id debe ser un UUID.",
        },
        expected_updated_at: { type: "string", format: "date-time" },
      },
      required: ["product"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
  },
  {
    name: "get_product",
    description: "Lee el documento completo de un producto propio, incluido el updated_at que se usa para reemplazarlo.",
    inputSchema: {
      type: "object",
      properties: { product_id: { type: "string", format: "uuid" } },
      required: ["product_id"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "list_products",
    description: "Lista los productos propios guardados en DropFlex. Devuelve su UUID, título y handle. Usa next_cursor para seguir y get_product para leer el producto elegido.",
    inputSchema: z.toJSONSchema(listProductsSchema, { io: "input" }) as Tool["inputSchema"],
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "get_product_pricing",
    description: "Lee el plan de precios de un producto propio. Si incluyes pricing, calcula una vista previa de los precios, márgenes y packs de 1 a 3 unidades. Antes de calcular, pregunta siempre al usuario cuánto paga al proveedor por unidad, incluso si Shopify o un plan anterior tienen un costo guardado.",
    inputSchema: z.toJSONSchema(getPricingSchema) as Tool["inputSchema"],
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "save_product_pricing",
    description: "Calcula y guarda el plan de precios y packs de un producto propio en DropFlex. Pregunta siempre al usuario cuánto paga al proveedor por unidad y envíalo como pricing.unit_cost. Usa la revisión de get_product_pricing. El plan queda disponible para preparar la oferta de la ficha de producto.",
    inputSchema: z.toJSONSchema(savePricingSchema) as Tool["inputSchema"],
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "import_aliexpress_reviews",
    description: "Inicia la importación de reseñas de AliExpress para un producto propio. Guarda borradores sin duplicar reseñas existentes. Consulta get_product_review_import para saber cuándo termina.",
    inputSchema: z.toJSONSchema(reviewImportSchema, { io: "input" }) as Tool["inputSchema"],
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  },
  {
    name: "get_product_review_import",
    description: "Consulta el avance y resultado de la última importación de reseñas de un producto propio. Usa get_product para leer las reseñas guardadas.",
    inputSchema: z.toJSONSchema(getReviewImportSchema) as Tool["inputSchema"],
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "prepare_product_image_upload",
    description: "Prepara la carga privada de un PNG, JPEG o WebP de hasta 8 MiB para un producto existente. Envía el archivo mediante PUT a upload_url con los headers devueltos. Después de un PUT exitoso, añade media a pdp.media con la clave media_id y referencia ese ID en la galería al llamar a save_product. DropFlex comprime la imagen a WebP al guardar y establece sus dimensiones finales. La URL temporal recibe el archivo original y media identifica el WebP final.",
    inputSchema: z.toJSONSchema(imageUploadSchema) as Tool["inputSchema"],
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
];

const securitySchemes = [{ type: "oauth2", scopes: ["email", "offline_access"] }];
const advertisedTools = tools.map((tool) => ({ ...tool, securitySchemes, _meta: { securitySchemes } }));

const [validateSave, validateGet] = tools.slice(0, 2).map((tool) =>
  ajv.compile<{ product?: ProductGalleryDocument; product_id?: string; expected_updated_at?: string }>(tool.inputSchema),
);

function success(result: Record<string, unknown>): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
}

function failure(message: string, details = {}): CallToolResult {
  return { ...success({ error: message, ...details }), isError: true };
}

function databaseError(error: PostgrestError): CallToolResult {
  switch (error.code) {
    case "PT404":
      return failure("Producto no encontrado.", { code: "not_found" });
    case "PT409":
      return failure("El ID ya existe o la revisión cambió. Lee el producto antes de volver a guardar.", { code: "conflict" });
    case "42501":
      return failure("No tienes acceso al producto.", { code: "forbidden" });
    case "22023":
      return failure(error.message, { code: "invalid_document" });
    case "23503":
      return failure("El documento contiene una referencia inexistente o incompatible.", { code: "invalid_reference" });
    case "23505":
      return failure("Hay un identificador duplicado en el documento o en el catálogo.", { code: "duplicate_id" });
    case "22001":
    case "22003":
    case "22P02":
    case "23502":
    case "23514":
      return failure("El documento incumple una restricción del modelo de datos.", { code: "invalid_document" });
    default:
      console.error("Product MCP database error", error.code);
      return failure("No se pudo completar la operación de productos.", { code: "database_error" });
  }
}

interface ProductOperations {
  canWrite: boolean;
  get(id: string): PromiseLike<PostgrestSingleResponse<unknown>>;
  list(pageSize: number, cursor?: string): PromiseLike<PostgrestSingleResponse<{ id: string; title: string; handle: string | null }[]>>;
  save(product: ProductGalleryDocument, updatedAt: string | null): PromiseLike<PostgrestSingleResponse<{ id: string; updated_at: string }>>;
  getPricing(id: string): PromiseLike<PostgrestSingleResponse<ProductPricingContext>>;
  savePricing(id: string, updatedAt: string, currency: string, pricing: PricingSettings): PromiseLike<PostgrestSingleResponse<{ updated_at: string }>>;
  startReviewImport(input: ReviewImportInput): Promise<{ job: ReviewImportJob; created: boolean }>;
  getReviewImport(id: string): Promise<ReviewImportJob | null>;
  prepareImageUpload(input: z.infer<typeof imageUploadSchema>): ReturnType<typeof prepareProductImageUpload>;
}

async function productReviewTool(operations: ProductOperations, name: string, args: unknown): Promise<CallToolResult> {
  try {
    if (name === "get_product_review_import") {
      const parsed = getReviewImportSchema.safeParse(args);
      if (!parsed.success) return failure("Indica un product_id con formato UUID.", { code: "invalid_schema" });
      const job = await operations.getReviewImport(parsed.data.product_id);
      return success({ job, ...(job?.error_code ? { message: reviewImportMessages[job.error_code] } : {}) });
    }
    if (!operations.canWrite) return failure("Esta conexión solo tiene permiso de lectura.", { code: "forbidden" });
    const parsed = reviewImportSchema.safeParse(args);
    if (!parsed.success) return failure("Revisa el producto, el enlace de AliExpress y los filtros.", { code: "invalid_schema" });
    return success(await operations.startReviewImport(parsed.data));
  } catch (error) {
    if (error instanceof ReviewImportError) return failure(error.message, { code: error.code });
    console.error("Product MCP review import error", error);
    return failure(reviewImportMessages.save_failed, { code: "database_error" });
  }
}

async function productPricingTool(operations: ProductOperations, name: string, args: unknown): Promise<CallToolResult> {
  const saving = name === "save_product_pricing";
  if (saving && !operations.canWrite) return failure("Esta conexión solo tiene permiso de lectura.", { code: "forbidden" });
  const parsed = saving ? savePricingSchema.safeParse(args) : getPricingSchema.safeParse(args);
  if (!parsed.success) {
    const issues = parsed.error.issues.map(({ path }) => path.join("."));
    const message = issues.includes("pricing.unit_cost") || (saving && issues.includes("pricing"))
      ? "Pregunta al usuario cuánto paga al proveedor por una unidad e indica pricing.unit_cost."
      : "Revisa los datos de la herramienta de precios.";
    return failure(message, { code: "invalid_schema", issues });
  }

  const { product_id, pricing } = parsed.data;
  const { data, error } = await operations.getPricing(product_id);
  if (error) return databaseError(error);

  const defaults = pricingDefaults(data.currency);
  const result = { product_id, updated_at: data.updated_at, currency: data.currency, defaults };
  if (!pricing) return success({ ...result, plan: readSavedPricing(data.pricing, data.currency) });
  const { plan, errors } = evaluatePricing({ ...defaults, ...pricing }, data.currency);
  if (!plan) return failure("Revisa los datos del plan de precios.", { code: "invalid_pricing", issues: errors });
  const revision = "expected_updated_at" in parsed.data ? parsed.data.expected_updated_at : undefined;
  if (typeof revision !== "string") return success({ ...result, plan, preview: true });

  const saved = await operations.savePricing(product_id, revision, data.currency, plan.settings);
  if (saved.error) return databaseError(saved.error);
  return success({ ...result, updated_at: saved.data.updated_at, plan });
}

export function createProductMcp(operations?: ProductOperations) {
  const server = new Server(
    { name: "dropflex-products", version: "1.4.0" },
    { capabilities: { tools: {}, resources: {} } },
  );
  server.setRequestHandler(ListResourcesRequestSchema, () => ({
    resources: [{ uri: schemaUri, name: "Contrato de producto DropFlex", mimeType: "application/schema+json" }],
  }));
  server.setRequestHandler(ReadResourceRequestSchema, ({ params }) => {
    if (params.uri !== schemaUri) throw new McpError(ErrorCode.InvalidParams, "Recurso no encontrado.");
    return { contents: [{ uri: schemaUri, mimeType: "application/schema+json", text: JSON.stringify(productSchema) }] };
  });
  server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: !operations || operations.canWrite ? advertisedTools : advertisedTools.filter((tool) => tool.annotations?.readOnlyHint),
  }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    if (!operations) throw new McpError(ErrorCode.InvalidRequest, "Se requiere autorización MCP.");
    const args = params.arguments;
    if (params.name === "prepare_product_image_upload") {
      if (!operations.canWrite) return failure("Esta conexión solo tiene permiso de lectura.", { code: "forbidden" });
      const parsed = imageUploadSchema.safeParse(args);
      if (!parsed.success) return failure("Indica un producto y una imagen PNG, JPEG o WebP de hasta 8 MiB.", { code: "invalid_schema" });
      try {
        const upload = await operations.prepareImageUpload(parsed.data);
        return upload ? success(upload) : failure("Producto no encontrado.", { code: "not_found" });
      } catch {
        return failure("No pudimos preparar la subida de la imagen. Reintenta en unos momentos.", { code: "upload_unavailable" });
      }
    }
    if (params.name === "import_aliexpress_reviews" || params.name === "get_product_review_import") {
      return productReviewTool(operations, params.name, args);
    }
    if (params.name === "get_product_pricing" || params.name === "save_product_pricing") {
      return productPricingTool(operations, params.name, args);
    }
    if (params.name === "list_products") {
      const parsed = listProductsSchema.safeParse(args ?? {});
      if (!parsed.success) return failure("Indica un page_size entre 1 y 50 y un cursor válido.", { code: "invalid_schema" });
      const { page_size, cursor } = parsed.data;
      const { data, error } = await operations.list(page_size + 1, cursor);
      if (error) return databaseError(error);

      const page = data.slice(0, page_size);
      return success({
        products: page.map(({ id, title, handle }) => ({ product_id: id, title, handle })),
        next_cursor: data.length > page_size ? page[page_size - 1].id : null,
      });
    }
    if (params.name === "get_product") {
      if (!validateGet(args) || !args.product_id) return failure("Indica un product_id con formato UUID.");
      const { data, error } = await operations.get(args.product_id);
      if (error) return databaseError(error);
      return data ? success({ product: data }) : failure("Producto no encontrado.", { code: "not_found" });
    }
    if (params.name !== "save_product") throw new McpError(ErrorCode.InvalidParams, "Herramienta no encontrada.");
    if (!operations.canWrite) return failure("Esta conexión solo tiene permiso de lectura.", { code: "forbidden" });
    if (!validateSave(args)) return failure("Indica un documento product y, para reemplazos, expected_updated_at.");
    if (!args.product || !validateProduct(args.product)) {
      const issues = validateProduct.errors?.slice(0, 25).map(({ instancePath, keyword, message, params }) => ({
        path: instancePath || "/", keyword, message, params,
      }));
      return failure("El documento no coincide con product.json.", { code: "invalid_schema", issues });
    }
    try {
      const { data, error } = await operations.save(args.product, args.expected_updated_at ?? null);
      if (error) return databaseError(error);
      return success({ product_id: data.id, updated_at: data.updated_at });
    } catch (error) {
      if (error instanceof GalleryImageError) return failure(error.message, { code: "invalid_image" });
      console.error("Product MCP save error", error);
      return failure("No pudimos guardar el producto. Reintenta en unos momentos.", { code: "save_unavailable" });
    }
  });
  return server;
}
