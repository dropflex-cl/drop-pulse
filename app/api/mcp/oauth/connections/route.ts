import { assertConsentOrigin, revokeMcpConnection } from "@/lib/mcp/consent";
import { mcpHttpError, noStore, readConsentForm } from "@/lib/mcp/http";
import { McpAuthError } from "@/lib/mcp/oauth";

export async function POST(request: Request) {
  let clientId;
  try {
    assertConsentOrigin(request);
    clientId = (await readConsentForm(request)).get("client_id");
  } catch (error) {
    return mcpHttpError(error);
  }

  let result = "revoked=1";
  try {
    await revokeMcpConnection(clientId);
  } catch (error) {
    if (error instanceof McpAuthError && error.status === 401) return mcpHttpError(error);
    result = error instanceof McpAuthError && error.status === 503 ? "error=cleanup" : "error=revoke";
  }
  return new Response(null, { status: 303, headers: { ...noStore, Location: `/oauth/connections?${result}` } });
}
