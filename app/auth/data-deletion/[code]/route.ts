import { NextResponse } from "next/server";
import { integrationAdmin } from "@/lib/integrations/store";

export async function GET(_request: Request, context: RouteContext<"/auth/data-deletion/[code]">) {
  const { code } = await context.params;
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(code)) {
    return new NextResponse("No encontramos esta solicitud.", { status: 404 });
  }
  const { data, error } = await integrationAdmin().from("data_deletion_requests")
    .select("confirmation_code").eq("confirmation_code", code).maybeSingle();
  if (error) return new NextResponse("No pudimos consultar la solicitud.", { status: 503 });
  return data
    ? new NextResponse("DropFlex eliminó los datos de la conexión de Meta asociados a esta solicitud.")
    : new NextResponse("No encontramos esta solicitud.", { status: 404 });
}
