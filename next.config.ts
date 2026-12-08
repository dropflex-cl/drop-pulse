import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  outputFileTracingIncludes: {
    "/api/shopify/template": ["./lib/shopify/shrine/liquid/*.liquid"],
  },
};

export default nextConfig;
