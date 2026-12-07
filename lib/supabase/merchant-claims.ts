/** Solo para claims cuya firma ya verificó Supabase. */
export function isMerchantSessionClaims<T extends { sub?: unknown }>(
  claims: T | null | undefined,
): claims is T & { sub: string } {
  if (!claims) return false;
  const { aud, role, is_anonymous, client_id, mcp_auth_session_id } = claims as Record<string, unknown>;
  const directAudience = aud === "authenticated" ||
    (Array.isArray(aud) && aud.length === 1 && aud[0] === "authenticated");
  return typeof claims.sub === "string" && role === "authenticated" && directAudience &&
    is_anonymous === false && client_id == null && mcp_auth_session_id == null;
}
