import { Suspense } from "react";
import { ConnectionLoading } from "@/components/connection-header";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FormAlert } from "@/components/ui/form-alert";
import { Label } from "@/components/ui/label";
import { SubmitButton } from "@/components/ui/submit-button";
import { authorizationIdSchema, loadConsent } from "@/lib/mcp/consent";

export const metadata = { title: "Autoriza la conexión MCP · DropFlex" };

type SearchParams = Promise<{ authorization_id?: string | string[] }>;

async function Consent({ searchParams }: { searchParams: SearchParams }) {
  const id = authorizationIdSchema.safeParse((await searchParams).authorization_id);
  let consent;
  try {
    if (id.success) consent = await loadConsent(id.data);
  } catch {
    // Una solicitud inválida y un consentimiento nativo sin grant se recuperan desde Conexiones.
  }
  if (consent?.redirectUrl) redirect(consent.redirectUrl);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Autoriza la conexión MCP</CardTitle>
        {consent?.ticket && (
          <CardDescription>{consent.clientName} solicita acceso a tu catálogo de DropFlex durante 30 días.</CardDescription>
        )}
      </CardHeader>
      <CardContent>
        {consent?.ticket ? (
          <form action="/api/mcp/oauth/consent" method="post" className="space-y-5">
            <input type="hidden" name="ticket" value={consent.ticket} />
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Permisos del cliente</legend>
              <p className="text-sm text-muted-foreground">Leer productos está incluido al autorizar la conexión.</p>
              {consent.sharesEmail && (
                <p className="text-sm text-muted-foreground">El cliente también recibe el correo de tu cuenta.</p>
              )}
              <Label className="flex min-h-11 cursor-pointer items-center gap-3">
                <input name="write" value="yes" type="checkbox" className="size-4 accent-primary" />
                Crear y editar productos
              </Label>
            </fieldset>
            <div className="flex flex-wrap gap-3">
              <SubmitButton name="decision" value="approve" pendingLabel="Autorizando…" className="min-h-11">Autorizar</SubmitButton>
              <Button name="decision" value="deny" type="submit" variant="outline" className="min-h-11">Rechazar</Button>
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            <FormAlert>La solicitud venció o el acceso está inactivo. Revisa tus conexiones y vuelve a conectar el cliente.</FormAlert>
            <Button asChild variant="outline"><Link href="/oauth/connections">Revisar conexiones</Link></Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default function Page({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<ConnectionLoading />}>
      <Consent searchParams={searchParams} />
    </Suspense>
  );
}
