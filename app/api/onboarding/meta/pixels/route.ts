import { NextResponse, type NextRequest } from "next/server";
import { ConnectionError, connectionMessages } from "@/lib/integrations/errors";
import { isMetaAccountId, loadMetaPixels, metaAuthorization } from "@/lib/integrations/meta";
import { sessionUserId } from "@/lib/integrations/session";
import { shopifyConnection, shopifyIsConnected } from "@/lib/integrations/store";

export async function GET(request: NextRequest) {
  const userId = await sessionUserId();
  if (!userId) return NextResponse.json({ error: "Inicia sesión para continuar." }, { status: 401 });

  const account = request.nextUrl.searchParams.get("account");
  if (!account || !isMetaAccountId(account)) return NextResponse.json({ error: "Elige una cuenta válida." }, { status: 400 });
  try {
    if (!shopifyIsConnected(await shopifyConnection(userId))) {
      return NextResponse.json({ error: "Conecta Shopify para continuar." }, { status: 409 });
    }
    const authorization = await metaAuthorization(userId);
    if (request.nextUrl.searchParams.get("authorization") !== authorization.id) throw new ConnectionError("expired");
    return NextResponse.json({ pixels: await loadMetaPixels(authorization.token, account) }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return NextResponse.json({
      error: error instanceof ConnectionError ? error.message : connectionMessages.unavailable,
    }, { status: error instanceof ConnectionError && error.code !== "unavailable" ? 409 : 502 });
  }
}
