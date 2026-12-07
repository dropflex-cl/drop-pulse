"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { IntegrationConfigError } from "@/lib/integrations/env";
import { ConnectionError, connectionMessages } from "@/lib/integrations/errors";
import { loadMetaAssets, loadMetaPixels, metaAuthorization, metaAuthorizeUrl, saveMetaAssets } from "@/lib/integrations/meta";
import { oauthCookieOptions, PENDING_SHOP_COOKIE } from "@/lib/integrations/oauth-state";
import { sessionUserId } from "@/lib/integrations/session";
import { normalizeShopifyDomain, shopifyAuthorizeUrl } from "@/lib/integrations/shopify";
import { shopifyConnection, shopifyIsConnected } from "@/lib/integrations/store";

type FormState = { error: string; field?: string } | null;

function formError(error: unknown): FormState {
  if (error instanceof ConnectionError) return { error: error.message };
  if (error instanceof IntegrationConfigError) {
    console.error(error.message);
    return { error: connectionMessages.configuration };
  }
  console.error("Error en el onboarding", error instanceof Error ? error.name : "Error desconocido");
  return { error: connectionMessages.unavailable };
}

async function requireUser() {
  const userId = await sessionUserId();
  if (!userId) redirect("/auth/login");
  return userId;
}

export async function startShopify(_previous: FormState, form: FormData): Promise<FormState> {
  const userId = await requireUser();
  const input = form.get("shop");
  const shop = typeof input === "string" && input.length <= 200 ? normalizeShopifyDomain(input) : null;
  if (!shop) return { field: "shop", error: "Escribe el dominio de tu tienda, por ejemplo mitienda.myshopify.com." };

  let url: string;
  try {
    url = await shopifyAuthorizeUrl(userId, shop);
    (await cookies()).set(PENDING_SHOP_COOKIE, "", oauthCookieOptions(0));
  } catch (error) {
    return formError(error);
  }
  redirect(url);
}

export async function startMeta(): Promise<FormState> {
  const userId = await requireUser();
  if (!shopifyIsConnected(await shopifyConnection(userId))) redirect("/onboarding/shopify");

  let url: string;
  try {
    url = await metaAuthorizeUrl(userId);
  } catch (error) {
    return formError(error);
  }
  redirect(url);
}

export async function finishMeta(_previous: FormState, form: FormData): Promise<FormState> {
  const userId = await requireUser();
  if (!shopifyIsConnected(await shopifyConnection(userId))) redirect("/onboarding/shopify");
  try {
    const authorization = await metaAuthorization(userId);
    if (form.get("authorization") !== authorization.id) throw new ConnectionError("expired");

    const { accounts, pages } = await loadMetaAssets(authorization.token);
    const account = accounts.find(({ id }) => id === form.get("account"));
    if (!account) return { field: "account", error: "Elige una cuenta publicitaria activa." };
    const page = pages.find(({ id }) => id === form.get("page"));
    if (!page) return { field: "page", error: "Elige una página a la que tengas acceso." };
    const pixels = await loadMetaPixels(authorization.token, account.id);
    const pixel = pixels.find(({ id }) => id === form.get("pixel"));
    if (!pixel) return { field: "pixel", error: "Elige un píxel de la cuenta publicitaria seleccionada." };

    await saveMetaAssets(userId, authorization.id, account, page, pixel);
  } catch (error) {
    return formError(error);
  }
  redirect("/protected");
}
