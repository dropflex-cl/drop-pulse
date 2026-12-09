import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { integrationAdmin } from "@/lib/integrations/store";
import { mcpConfigurationOr404, mcpCors, mcpHttpError, noStore, readPublicMcpDiscovery } from "@/lib/mcp/http";
import { assertMcpRequestOrigin, authenticateMcp } from "@/lib/mcp/oauth";
import { checkLiveMcpGrant } from "@/lib/mcp/oauth-store";
import { createProductMcp } from "@/lib/products/mcp";
import { optimizeProductGallery, prepareProductImageUpload } from "@/lib/products/media";
import { getReviewImport, startReviewImport } from "@/lib/reviews/import";

export const maxDuration = 300;

async function handle(request: Request) {
  let config;
  try {
    config = mcpConfigurationOr404();
    assertMcpRequestOrigin(request, config);
    const headers = { ...noStore, ...mcpCors(request, config) };
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: {
        ...headers,
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, MCP-Protocol-Version",
      } });
    }

    const discovery = request.headers.has("authorization") ? undefined : await readPublicMcpDiscovery(request);
    const delegated = discovery ? undefined : await authenticateMcp(request, config, checkLiveMcpGrant);
    if (request.method !== "POST") {
      return new Response(null, { status: 405, headers: { ...headers, Allow: "POST, OPTIONS" } });
    }

    const server = delegated ? authorizedServer(delegated) : createProductMcp();
    const transport = new WebStandardStreamableHTTPServerTransport({
      enableJsonResponse: true,
    });
    try {
      await server.connect(transport);
      const response = await transport.handleRequest(request, discovery ? { parsedBody: discovery } : undefined);
      const responseHeaders = new Headers(response.headers);
      for (const [name, value] of Object.entries(headers)) responseHeaders.set(name, value);
      return new Response(response.body, { status: response.status, headers: responseHeaders });
    } finally {
      await server.close();
    }
  } catch (error) {
    const response = mcpHttpError(error, config);
    if (config) {
      for (const [name, value] of Object.entries(mcpCors(request, config))) response.headers.set(name, value);
    }
    return response;
  }
}

function authorizedServer({ identity, scopes }: Awaited<ReturnType<typeof authenticateMcp>>) {
  const db = integrationAdmin();
  return createProductMcp({
    canWrite: scopes.includes("products:write"),
    get: (id) => db.rpc("mcp_product_operation", { ...identity, p_product_id: id }),
    list: (limit, cursor) => {
      const query = db.from("products").select("id,title,handle")
        .eq("user_id", identity.p_user_id).order("id").limit(limit);
      return cursor ? query.gt("id", cursor) : query;
    },
    save: async (product, updatedAt) => {
      await optimizeProductGallery(db, identity.p_user_id, product);
      return db.rpc("mcp_product_operation", {
        ...identity, p_document: product, p_expected_updated_at: updatedAt,
      });
    },
    getPricing: (id) => db.rpc("mcp_product_pricing", { ...identity, p_product_id: id }),
    savePricing: (id, updatedAt, currency, pricing) => db.rpc("mcp_product_pricing", {
      ...identity, p_product_id: id, p_expected_updated_at: updatedAt, p_currency: currency, p_pricing: pricing,
    }),
    startReviewImport: (input) => startReviewImport(identity.p_user_id, input),
    getReviewImport: (id) => getReviewImport(identity.p_user_id, id),
    prepareImageUpload: (input) => prepareProductImageUpload(db, identity.p_user_id, input),
  });
}

export { handle as POST, handle as GET, handle as DELETE, handle as OPTIONS };
