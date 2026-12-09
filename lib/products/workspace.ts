import "server-only";

import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { z } from "zod";
import { sessionUserId } from "@/lib/integrations/session";
import { createClient } from "@/lib/supabase/server";

export const readWorkspaceProduct = cache(async (id: string) => {
  const userId = await sessionUserId();
  if (!userId) redirect("/auth/login");
  if (!z.uuid().safeParse(id).success) notFound();

  const db = await createClient();
  const { data: product, error } = await db.from("products")
    .select("title,currency,updated_at,pricing,dropi_product_url,appearance")
    .eq("id", id).eq("user_id", userId).maybeSingle();
  if (!error && !product) notFound();

  return { db, product, userId };
});
