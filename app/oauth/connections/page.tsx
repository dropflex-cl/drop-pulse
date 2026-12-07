import { Suspense } from "react";
import { ConnectionLoading } from "@/components/connection-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { listMcpConnections } from "@/lib/mcp/consent";

export const metadata = { title: "Conexiones MCP · DropFlex" };

const expiryFormat = new Intl.DateTimeFormat("es-CL", { dateStyle: "medium", timeZone: "America/Santiago" });

type SearchParams = Promise<{ error?: string; revoked?: string }>;

async function Connections({ searchParams }: { searchParams: SearchParams }) {
  const result = await searchParams;
  let connections: Awaited<ReturnType<typeof listMcpConnections>> | undefined;
  try {
    connections = await listMcpConnections();
  } catch {
    // La vista sigue disponible para explicar por qué no se puede cargar la lista.
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Conexiones MCP</CardTitle>
        <CardDescription>Revisa y revoca el acceso de los clientes a tu catálogo.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {result.error === "cleanup" && <FormAlert>El acceso quedó revocado. Reintenta para cerrar también las sesiones en Supabase.</FormAlert>}
        {result.error === "revoke" && <FormAlert>No pudimos revocar la conexión. Reintenta.</FormAlert>}
        {result.error === "consent" && <FormAlert>No pudimos completar la autorización. Revisa el estado de la conexión y vuelve a conectarla.</FormAlert>}
        {result.revoked === "1" && <p role="status" className="text-sm">Conexión revocada.</p>}
        {!connections && <FormAlert>No pudimos consultar las conexiones MCP. Reintenta en unos momentos.</FormAlert>}
        {connections?.length === 0 && <p className="text-sm text-muted-foreground">Todavía no tienes conexiones MCP.</p>}
        {connections && connections.length > 0 && (
          <ul className="divide-y">
            {connections.map((client) => (
              <li key={client.client_id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="break-words font-medium">{client.client_name?.slice(0, 160) || "Cliente MCP"}</p>
                  <p className="text-sm text-muted-foreground">
                    {client.active
                      ? (client.scopes.includes("products:write") ? "Lectura y escritura" : "Solo lectura")
                      : (client.native_consent ? "Acceso inactivo" : "Acceso revocado")}
                    {client.active && client.expires_at && ` · Vence el ${expiryFormat.format(new Date(client.expires_at))}`}
                  </p>
                </div>
                {(client.active || client.native_consent) && (
                  <form action="/api/mcp/oauth/connections" method="post">
                    <input type="hidden" name="client_id" value={client.client_id} />
                    <SubmitButton variant="outline" pendingLabel="Revocando…" className="min-h-11"
                      aria-label={`Revocar conexión con ${client.client_name?.slice(0, 160) || "cliente MCP"}`}>
                      Revocar
                    </SubmitButton>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

export default function Page({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<ConnectionLoading />}>
      <Connections searchParams={searchParams} />
    </Suspense>
  );
}
