import Link from "next/link";
import { LogoutButton } from "@/components/logout-button";

export function ConnectionHeader() {
  return (
    <header className="border-b bg-background">
      <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-5 sm:px-8">
        <Link className="text-lg font-semibold tracking-tight" href="/onboarding">DropFlex</Link>
        <LogoutButton variant="ghost" size="sm">Cerrar sesión</LogoutButton>
      </div>
    </header>
  );
}

export function ConnectionLoading() {
  return <p role="status" className="text-sm text-muted-foreground">Cargando conexiones…</p>;
}
