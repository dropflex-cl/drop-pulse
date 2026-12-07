import "server-only";
import { integrationAdmin } from "@/lib/integrations/store";
import type { DelegatedIdentity } from "./oauth";

type OAuthRpc = "mcp_prepare_oauth_grant" | "mcp_activate_oauth_grant" |
  "mcp_revoke_oauth_grant" | "mcp_oauth_authorization_context" | "mcp_list_oauth_grants";

export async function oauthRpc(name: OAuthRpc, args: Record<string, unknown>) {
  const { data, error } = await integrationAdmin().rpc(name, args).abortSignal(AbortSignal.timeout(5000));
  if (error) throw new Error("No pudimos comprobar o guardar la autorización MCP.");
  return data as unknown;
}

export async function checkLiveMcpGrant(identity: DelegatedIdentity, signal: AbortSignal) {
  const { data, error } = await integrationAdmin()
    .rpc("mcp_check_oauth_grant", { ...identity })
    .abortSignal(AbortSignal.any([signal, AbortSignal.timeout(5000)]));
  if (error) throw new Error("No pudimos comprobar la autorización MCP.");
  return data as unknown;
}
