import "server-only";

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { appOrigin, oauthStateSecret, type Provider } from "./env";

const STATE_TTL = 10 * 60;
export const PENDING_SHOP_COOKIE = "df_pending_shop";

type OAuthState = {
  provider: Provider;
  userId: string;
  nonce: string;
  issuedAt: number;
  returnTo?: "/protected";
};

export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function stateSignature(payload: string) {
  return createHmac("sha256", oauthStateSecret()).update(payload).digest("base64url");
}

export function oauthCookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: appOrigin().startsWith("https:"),
    path: "/",
    maxAge,
  };
}

export async function beginOAuth(provider: Provider, userId: string, returnTo?: OAuthState["returnTo"]): Promise<string> {
  const nonce = randomBytes(24).toString("base64url");
  const state: OAuthState = { provider, userId, nonce, issuedAt: Date.now(), returnTo };
  const payload = Buffer.from(JSON.stringify(state)).toString("base64url");
  const signature = stateSignature(payload);

  (await cookies()).set(`df_oauth_${provider}`, nonce, oauthCookieOptions(STATE_TTL));
  return `${payload}.${signature}`;
}

export async function finishOAuth(raw: string | null, provider: Provider, userId: string | null) {
  const jar = await cookies();
  const name = `df_oauth_${provider}`;
  const nonce = jar.get(name)?.value;
  if (!userId || !nonce || !raw || raw.length > 1024) return null;

  const [payload, signature, extra] = raw.split(".");
  if (!payload || !signature || extra !== undefined || !safeEqual(stateSignature(payload), signature)) return null;

  const state: OAuthState = JSON.parse(Buffer.from(payload, "base64url").toString());
  const age = Date.now() - state?.issuedAt;
  if (
    state?.provider !== provider || state.userId !== userId ||
    typeof state.nonce !== "string" || !safeEqual(nonce, state.nonce) ||
    !Number.isFinite(age) || age < 0 || age > STATE_TTL * 1000
  ) return null;

  jar.set(name, "", oauthCookieOptions(0));
  return state;
}
