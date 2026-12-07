import "server-only";

export class IntegrationConfigError extends Error {}

function required(name: string, pattern?: RegExp) {
  const value = process.env[name]?.trim();
  if (!value || (pattern && !pattern.test(value))) {
    throw new IntegrationConfigError(`Falta configurar ${name}.`);
  }
  return value;
}

export function appOrigin(): string {
  const value = required("APP_URL");
  if (!URL.canParse(value)) throw new IntegrationConfigError("APP_URL debe ser el origen público de DropFlex.");
  const url = new URL(value);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (
    (url.protocol !== "https:" && !(local && url.protocol === "http:")) ||
    url.username || url.password || url.pathname !== "/" || url.search || url.hash
  ) {
    throw new IntegrationConfigError("APP_URL debe ser el origen público de DropFlex.");
  }
  return url.origin;
}

export type Provider = "shopify" | "meta";

export function oauthRedirectUri(provider: Provider) {
  return `${appOrigin()}/api/onboarding/${provider}/callback`;
}

export function oauthStateSecret() {
  return required("OAUTH_STATE_SECRET", /^.{32,}$/);
}

export function shopifyEnv() {
  return {
    clientId: required("SHOPIFY_API_KEY"),
    secret: required("SHOPIFY_API_SECRET"),
    version: required("SHOPIFY_API_VERSION", /^\d{4}-(01|04|07|10)$/),
    redirectUri: oauthRedirectUri("shopify"),
  };
}

export function metaEnv() {
  return {
    clientId: required("META_APP_ID"),
    secret: required("META_APP_SECRET"),
    configId: process.env.META_LOGIN_CONFIG_ID?.trim(),
    version: required("META_GRAPH_VERSION", /^v\d{2,3}\.0$/),
    redirectUri: oauthRedirectUri("meta"),
  };
}

export function serviceRoleKey() {
  return required("SUPABASE_SERVICE_ROLE_KEY");
}
