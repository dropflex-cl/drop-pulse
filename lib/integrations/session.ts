import "server-only";

import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { isMerchantSessionClaims } from "@/lib/supabase/merchant-claims";
import { hasEnvVars } from "@/lib/utils";

export const sessionUserId = cache(async () => {
  if (!hasEnvVars) return null;

  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  return isMerchantSessionClaims(data?.claims) ? data.claims.sub : null;
});
