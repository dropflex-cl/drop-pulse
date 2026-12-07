import { z } from "zod";

export const MCP_SCOPES = ["products:read", "products:write"] as const;

export const mcpScopesSchema = z.array(z.enum(MCP_SCOPES)).min(1).max(MCP_SCOPES.length)
  .refine((scopes) => new Set(scopes).size === scopes.length && scopes.includes("products:read"));
