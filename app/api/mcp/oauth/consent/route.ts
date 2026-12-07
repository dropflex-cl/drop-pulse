import { assertConsentOrigin, consentDecisionSchema, decideConsent } from "@/lib/mcp/consent";
import { mcpHttpError, noStore, readConsentForm } from "@/lib/mcp/http";
import { McpAuthError } from "@/lib/mcp/oauth";

export async function POST(request: Request) {
  try {
    assertConsentOrigin(request);
    const form = await readConsentForm(request);
    const input = consentDecisionSchema.parse({
      ticket: form.get("ticket"),
      decision: form.get("decision"),
      scopes: form.get("write") === "yes" ? ["products:read", "products:write"] : ["products:read"],
    });
    const location = await decideConsent(input);
    return new Response(null, { status: 303, headers: { ...noStore, Location: location, "Referrer-Policy": "no-referrer" } });
  } catch (error) {
    if (error instanceof McpAuthError) return mcpHttpError(error);
    return new Response(null, {
      status: 303,
      headers: { ...noStore, Location: "/oauth/connections?error=consent" },
    });
  }
}
