import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { LogoutButton } from "@/components/logout-button";

export function ConnectionHeader() {
  return (
    <header className="border-b bg-background">
      <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-5 sm:px-8">
        <Link className="text-lg font-semibold tracking-tight" href="/onboarding">DropFlex</Link>
        <div className="flex items-center gap-3">
          <Suspense>
            <McpConnectionsLink />
          </Suspense>
          <LogoutButton variant="ghost" size="sm">Cerrar sesión</LogoutButton>
        </div>
      </div>
    </header>
  );
}

async function McpConnectionsLink() {
  await connection();
  if (process.env.MCP_ENABLED !== "true") return null;
  return (
    <Link className="inline-flex min-h-11 items-center text-sm underline-offset-4 hover:underline" href="/oauth/connections">
      Conexiones MCP
    </Link>
  );
}

export function ConnectionLoading() {
  return <p role="status" className="text-sm text-muted-foreground">Cargando conexiones…</p>;
}
