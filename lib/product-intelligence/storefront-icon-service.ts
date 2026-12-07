import "server-only";
import { STOREFRONT_ICON_KEYS, STOREFRONT_ICON_LABELS } from "@/lib/shopify/components/_shared/storefront-icon";
import { commandHash } from "./concurrency";
import type { ToolCommand } from "./mcp";
import type { DelegatedIdentity } from "./oauth";
import { requireScopes, toolScopes, type Principal } from "./policy";
import { contextAccess, type StorefrontIconRepository } from "./repository";
import { parseToolInput, parseToolOutput } from "./validation";

export async function storefrontIconCommand(
  repository: StorefrontIconRepository, principal: Principal,
  command: Extract<ToolCommand, { tool: "get_storefront_icon" | "save_storefront_icon" }>,
  signal: AbortSignal, identity?: DelegatedIdentity,
) {
  requireScopes(principal, toolScopes[command.tool]);
  const access = contextAccess(principal, identity);
  if (command.tool === "save_storefront_icon") {
    const input = parseToolInput(command.tool, command.input);
    const result = await repository.storefrontIcon({
      p_access: access, p_product_id: input.product_id, p_icon: input.icon, p_key: input.idempotency_key,
      p_hash: commandHash(command.tool, input), p_dry_run: input.dry_run,
    }, signal);
    return parseToolOutput(command.tool, result);
  }
  const input = parseToolInput(command.tool, command.input);
  const result = parseToolOutput("save_storefront_icon", await repository.storefrontIcon({
    p_access: access, p_product_id: input.product_id,
  }, signal));
  if (!result.ok) return result;
  const options = STOREFRONT_ICON_KEYS.map(key => ({ key, label: STOREFRONT_ICON_LABELS[key] }));
  return parseToolOutput(command.tool, { ...result, data: { ...result.data, options } });
}
