export function mcpLoginReturn(value: unknown): string | undefined {
  if (value === "/oauth/connections") return value;
  if (typeof value !== "string") return;
  const consent = /^\/oauth\/consent\?authorization_id=([A-Za-z0-9_-]{1,256})$/.exec(value);
  return consent?.[0];
}
