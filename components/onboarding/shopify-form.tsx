"use client";

import { useActionState, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { startShopify } from "@/app/onboarding/actions";
import { FormAlert } from "@/components/ui/form-alert";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SubmitButton } from "@/components/ui/submit-button";

export function ShopifyForm({ suggestedShop }: { suggestedShop?: string }) {
  const [state, action] = useActionState(startShopify, null);
  const [shop, setShop] = useState(suggestedShop ?? "");
  return (
    <form action={action} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="shop">Dominio de la tienda</Label>
        <Input
          id="shop"
          name="shop"
          value={shop}
          onChange={(event) => setShop(event.target.value)}
          placeholder="mitienda.myshopify.com"
          autoCapitalize="none"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          aria-invalid={state?.field === "shop" || undefined}
          maxLength={200}
          required
          className="h-10"
        />
      </div>
      <FormAlert>{state?.error}</FormAlert>
      <SubmitButton className="h-10 w-full" pendingLabel="Abriendo Shopify…">
        Autorizar en Shopify <ArrowUpRight aria-hidden="true" />
      </SubmitButton>
    </form>
  );
}
