import type { NextConfig } from "next";
import { mcpConfiguration } from "./lib/mcp/oauth";
import { shrineReleasePath } from "./lib/shopify/shrine/release.mjs";

const nextConfig: NextConfig = {
  cacheComponents: true,
  async redirects() {
    const config = mcpConfiguration();
    if (!config) return [];

    // Supabase can send consent to a deployment alias before the merchant signs in.
    const consentUrl = new URL("/oauth/consent", config.resourceUrl);
    const canonicalHost = consentUrl.hostname.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return [{
      source: consentUrl.pathname,
      missing: [{ type: "host", value: canonicalHost }],
      destination: consentUrl.href,
      permanent: false,
    }];
  },
  outputFileTracingIncludes: {
    "/api/shopify/template": ["./lib/shopify/shrine/liquid/*.liquid", "./lib/shopify/shrine/assets/*", `./${shrineReleasePath}`],
  },
};

export default nextConfig;
