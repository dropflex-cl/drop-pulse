import "server-only";

import { createClient as createAdminClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { serviceRoleKey } from "./env";

export function integrationAdmin() {
  return createAdminClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceRoleKey(), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export function databaseError(operation: string, error: { code?: string }): never {
  throw new Error(`${operation} (${error.code ?? "sin código"})`);
}

export async function shopifyConnection(userId: string) {
  const db = await createClient();
  const { data, error } = await db.from("shopify_connections")
    .select("shop_domain, shop_gid, shop_name, currency, status, scopes, connected_at, token_expires_at, refresh_token_expires_at")
    .eq("user_id", userId).maybeSingle();
  if (error) databaseError("Leer conexión Shopify", error);
  return data;
}

export async function metaConnection(userId: string) {
  const db = await createClient();
  const { data, error } = await db.from("meta_connections")
    .select("authorization_id, status, token_expires_at, data_access_expires_at, ad_account_id, ad_account_name, page_id, page_name, pixel_id, pixel_name")
    .eq("user_id", userId).maybeSingle();
  if (error) databaseError("Leer conexión Meta", error);
  return data;
}

export async function integrationToken(kind: "shopify" | "shopify_refresh" | "meta", userId: string) {
  const { data, error } = await integrationAdmin().rpc("get_integration_token", { p_kind: kind, p_user_id: userId });
  if (error) databaseError("Leer secreto de integración", error);
  return typeof data === "string" && data ? data : null;
}

export function isExpired(timestamp: string | null, withinMs = 0) {
  return timestamp !== null && Date.parse(timestamp) <= Date.now() + withinMs;
}

export function shopifyIsConnected(connection: Awaited<ReturnType<typeof shopifyConnection>>) {
  return connection?.status === "connected" && !isExpired(connection.refresh_token_expires_at);
}

export function metaIsAuthorized(connection: Awaited<ReturnType<typeof metaConnection>>) {
  return !!connection && !isExpired(connection.token_expires_at) && !isExpired(connection.data_access_expires_at);
}
