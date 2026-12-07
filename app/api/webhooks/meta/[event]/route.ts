import { NextResponse, type NextRequest } from "next/server";
import { appOrigin } from "@/lib/integrations/env";
import { verifyMetaSignedRequest } from "@/lib/integrations/meta";
import { integrationAdmin } from "@/lib/integrations/store";

export async function POST(request: NextRequest, context: RouteContext<"/api/webhooks/meta/[event]">) {
  const { event } = await context.params;
  if (event !== "deauthorize" && event !== "data-deletion") return new NextResponse(null, { status: 404 });

  const form = new URLSearchParams(await request.text());
  const signed = verifyMetaSignedRequest(form.get("signed_request"));
  if (!signed) return new NextResponse(null, { status: 401 });

  const deletion = event === "data-deletion";
  const { data, error } = await integrationAdmin().rpc("revoke_meta_connection", {
    p_fb_user_id: signed.userId,
    p_deletion_key: deletion ? signed.requestKey : null,
    p_event_at: signed.issuedAt,
  });
  if (error) {
    console.error("Procesar webhook Meta", error.code);
    return new NextResponse(null, { status: 500 });
  }
  if (!deletion) return new NextResponse(null, { status: 204 });
  return NextResponse.json({
    url: `${appOrigin()}/auth/data-deletion/${data}`,
    confirmation_code: data,
  });
}
