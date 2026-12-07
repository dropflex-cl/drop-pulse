import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema, ErrorCode, ListResourcesRequestSchema, ListToolsRequestSchema,
  McpError, ReadResourceRequestSchema, type CallToolResult, type Tool,
} from "@modelcontextprotocol/sdk/types.js";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import type { PostgrestError, PostgrestSingleResponse } from "@supabase/supabase-js";
import schema from "@/docs/product.json";

const productSchema = Object.fromEntries(
  Object.entries(schema).filter(([key]) => key !== "examples" && !key.startsWith("x-")),
);
const schemaUri = "dropflex://products/schema";
const ajv = new Ajv2020({ strict: false, allErrors: true, multipleOfPrecision: 8 });
addFormats(ajv);
const validateProduct = ajv.compile(productSchema);

const tools: Tool[] = [
  {
    name: "save_product",
    description: "Crea un producto con su documento completo o reemplaza uno existente. Consulta dropflex://products/schema. Para reemplazar, usa el updated_at de get_product como expected_updated_at. Los campos y secciones omitidos se eliminan del documento existente. La escritura es atómica en DropFlex.",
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
];

const [validateSave, validateGet] = tools.map((tool) =>
  ajv.compile<{ product?: unknown; product_id?: string; expected_updated_at?: string }>(tool.inputSchema),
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
  save(product: unknown, updatedAt: string | null): PromiseLike<PostgrestSingleResponse<{ id: string; updated_at: string }>>;
}

export function createProductMcp(operations: ProductOperations) {
  const server = new Server(
    { name: "dropflex-products", version: "1.0.0" },
    { capabilities: { tools: {}, resources: {} } },
  );
  server.setRequestHandler(ListResourcesRequestSchema, () => ({
    resources: [{ uri: schemaUri, name: "Contrato de producto DropFlex", mimeType: "application/schema+json" }],
  }));
  server.setRequestHandler(ReadResourceRequestSchema, ({ params }) => {
    if (params.uri !== schemaUri) throw new McpError(ErrorCode.InvalidParams, "Recurso no encontrado.");
    return { contents: [{ uri: schemaUri, mimeType: "application/schema+json", text: JSON.stringify(productSchema) }] };
  });
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: operations.canWrite ? tools : tools.filter(({ name }) => name === "get_product") }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const args = params.arguments;
    if (params.name === "get_product") {
      if (!validateGet(args) || !args.product_id) return failure("Indica un product_id con formato UUID.");
      const { data, error } = await operations.get(args.product_id);
      if (error) return databaseError(error);
      return data ? success({ product: data }) : failure("Producto no encontrado.", { code: "not_found" });
    }
    if (params.name !== "save_product") throw new McpError(ErrorCode.InvalidParams, "Herramienta no encontrada.");
    if (!operations.canWrite) return failure("Esta conexión solo tiene permiso de lectura.", { code: "forbidden" });
    if (!validateSave(args)) return failure("Indica un documento product y, para reemplazos, expected_updated_at.");
    if (!validateProduct(args.product)) {
      const issues = validateProduct.errors?.slice(0, 25).map(({ instancePath, keyword, message, params }) => ({
        path: instancePath || "/", keyword, message, params,
      }));
      return failure("El documento no coincide con product.json.", { code: "invalid_schema", issues });
    }
    const { data, error } = await operations.save(args.product, args.expected_updated_at ?? null);
    if (error) return databaseError(error);
    return success({ product_id: data.id, updated_at: data.updated_at });
  });
  return server;
}
