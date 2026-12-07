import "server-only";
import { connection } from "next/server";
import { assertMcpRequestOrigin, McpAuthError, mcpConfiguration, protectedResourceMetadata } from "./oauth";

const metadataPath = "/.well-known/oauth-protected-resource/api/mcp";
export const noStore = { "Cache-Control": "no-store" };

export function mcpConfigurationOr404() {
  const config = mcpConfiguration();
  if (!config) throw new McpAuthError(404, "La conexión MCP está deshabilitada.");
  return config;
}

export function mcpCors(request: Request, config: ReturnType<typeof mcpConfigurationOr404>): Record<string, string> {
  const origin = request.headers.get("origin");
  if (!origin || !config.allowedOrigins.includes(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Expose-Headers": "WWW-Authenticate, MCP-Protocol-Version",
    Vary: "Origin",
  };
}

export function mcpHttpError(error: unknown, config?: ReturnType<typeof mcpConfigurationOr404>) {
  const auth = error instanceof McpAuthError
    ? error
    : new McpAuthError(503, "No pudimos completar la conexión MCP. Reintenta en unos momentos.");
  const headers = new Headers(noStore);
  if (auth.status === 401 && config) {
    headers.set("WWW-Authenticate", `Bearer resource_metadata="${new URL(metadataPath, config.resourceUrl)}"`);
  }
  return Response.json({ error: auth.message }, { status: auth.status, headers });
}

export async function serveMcpMetadata(request: Request) {
  await connection();
  try {
    const config = mcpConfigurationOr404();
    assertMcpRequestOrigin(request, config);
    return Response.json(protectedResourceMetadata(config), {
      headers: { ...noStore, ...mcpCors(request, config) },
    });
  } catch (error) {
    return mcpHttpError(error);
  }
}

export async function readConsentForm(request: Request) {
  const type = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (type !== "application/x-www-form-urlencoded") throw new McpAuthError(415, "Envía el formulario desde DropFlex.");
  // Los formularios nativos son pequeños, incluido el ticket firmado.
  const reader = request.body?.getReader();
  if (!reader) throw new McpAuthError(400, "El formulario está vacío.");
  const decoder = new TextDecoder();
  let bytes = 0;
  let body = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 8192) {
        await reader.cancel();
        throw new McpAuthError(413, "El formulario supera el tamaño permitido.");
      }
      body += decoder.decode(value, { stream: true });
    }
    return new URLSearchParams(body + decoder.decode());
  } finally {
    reader.releaseLock();
  }
}
