import { createRemoteJWKSet, jwtVerify } from "jose";
import { z } from "zod";
import { mcpScopesSchema } from "./policy";

const identitySchema = z.object({
  sub: z.uuid(), client_id: z.uuid(), session_id: z.uuid(), mcp_auth_session_id: z.uuid(), role: z.literal("dropflex_mcp"),
  mcp_scopes: mcpScopesSchema, mcp_grant_version: z.number().int().positive().max(2147483647),
  exp: z.number().int().positive(), iat: z.number().int().positive(), is_anonymous: z.literal(false),
});
export class McpAuthError extends Error {
  constructor(readonly status: 400 | 401 | 403 | 404 | 413 | 415 | 503, message = "Conecta de nuevo el cliente MCP para autorizar el acceso.") { super(message); }
}
export interface McpConfiguration {
  resourceUrl: string;
  issuer: string;
  jwksUrl: string;
  allowedOrigins: readonly string[];
}

function trustedUrl(value: string | undefined): URL {
  if (!value) throw new McpAuthError(503, "La conexión MCP aún no está configurada.");
  try {
    const url = new URL(value);
    if (url.username || url.password || url.search || url.hash || (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))) throw new Error();
    return url;
  } catch { throw new McpAuthError(503, "La conexión MCP aún no está configurada."); }
}

/** Configuración explícita; nunca confiar en Host/X-Forwarded-* para construir audience. */
export function mcpConfiguration(env: Record<string, string | undefined> = process.env): McpConfiguration | null {
  if (env.MCP_ENABLED !== "true") return null;
  const app = trustedUrl(env.APP_URL);
  const resource = trustedUrl(env.MCP_RESOURCE_URL);
  const supabase = trustedUrl(env.NEXT_PUBLIC_SUPABASE_URL);
  if (app.pathname !== "/" || resource.origin !== app.origin || resource.pathname !== "/api/mcp" || supabase.pathname !== "/") throw new McpAuthError(503, "La conexión MCP aún no está configurada.");
  const origins = [app.origin, ...(env.MCP_ALLOWED_ORIGINS?.split(",").filter(Boolean).map((value) => {
    const url = trustedUrl(value.trim());
    if (url.pathname !== "/") throw new McpAuthError(503);
    return url.origin;
  }) ?? [])];
  return { resourceUrl: resource.href, issuer: `${supabase.origin}/auth/v1`, jwksUrl: `${supabase.origin}/auth/v1/.well-known/jwks.json`, allowedOrigins: [...new Set(origins)] };
}

export interface DelegatedIdentity {
  p_user_id: string;
  p_client_id: string;
  p_session_id: string;
  p_token_session_id: string;
  p_version: number;
  p_resource_url: string;
  p_token_exp: number;
}

let jwks: ReturnType<typeof createRemoteJWKSet> | undefined;

export async function authenticateMcp(
  request: Request,
  config: McpConfiguration,
  checkLiveGrant: (identity: DelegatedIdentity, signal: AbortSignal) => Promise<unknown>,
) {
  const authorization = request.headers.get("authorization");
  if (!authorization || authorization.length > 16384 || !/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/i.test(authorization)) throw new McpAuthError(401);
  const now = new Date();
  let identity: z.infer<typeof identitySchema>;
  try {
    jwks ??= createRemoteJWKSet(new URL(config.jwksUrl), { timeoutDuration: 5000 });
    const verified = await jwtVerify(authorization.slice(7), jwks, { issuer: config.issuer, audience: config.resourceUrl, algorithms: ["ES256", "RS256"], currentDate: now, requiredClaims: ["iss", "aud", "exp", "iat", "sub"] });
    // JWT multi-audience también se rechaza: MCP no comparte el token con otro recurso.
    const audience = verified.payload.aud;
    if (audience !== config.resourceUrl && !(Array.isArray(audience) && audience.length === 1 && audience[0] === config.resourceUrl)) throw new Error();
    identity = identitySchema.parse(verified.payload);
    if (identity.iat > now.getTime() / 1000 + 5 || identity.iat >= identity.exp || identity.session_id === identity.mcp_auth_session_id) throw new Error();
  } catch { throw new McpAuthError(401); }
  const delegated: DelegatedIdentity = {
    p_user_id: identity.sub,
    p_client_id: identity.client_id,
    p_session_id: identity.mcp_auth_session_id,
    p_token_session_id: identity.session_id,
    p_version: identity.mcp_grant_version,
    p_resource_url: config.resourceUrl,
    p_token_exp: identity.exp,
  };
  let raw: unknown;
  try {
    raw = await checkLiveGrant(delegated, request.signal);
  } catch {
    throw new McpAuthError(503, "No pudimos comprobar la autorización. Reintenta en unos momentos.");
  }
  const live = mcpScopesSchema.safeParse(raw);
  if (!live.success) throw new McpAuthError(401);
  return { identity: delegated, scopes: identity.mcp_scopes.filter((scope) => live.data.includes(scope)) };
}

export function protectedResourceMetadata(config: McpConfiguration) {
  // scopes OAuth nativos de identidad; MCP_SCOPES se eligen en nuestra pantalla y viven en grants.
  return { resource: config.resourceUrl, authorization_servers: [config.issuer], scopes_supported: ["openid", "email", "offline_access"], bearer_methods_supported: ["header"], resource_name: "DropFlex Productos" };
}

export function assertMcpRequestOrigin(request: Request, config: McpConfiguration): void {
  // Next.js puede usar localhost al construir request.url detrás de un proxy.
  const host = request.headers.get("host") ?? new URL(request.url).host;
  if (host !== new URL(config.resourceUrl).host) {
    throw new McpAuthError(403, "El dominio de la solicitud no está autorizado.");
  }
  const origin = request.headers.get("origin");
  if (origin && !config.allowedOrigins.includes(origin)) {
    throw new McpAuthError(403, "El origen de la solicitud no está autorizado.");
  }
}
