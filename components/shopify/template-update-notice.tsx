"use client";

import { Layers3, LoaderCircle } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { FormAlert } from "@/components/ui/form-alert";
import type { TemplateStatus } from "@/lib/integrations/shopify-template";

const ENDPOINT = "/api/shopify/template";
const POLL_MS = 60_000;

async function readResponse<T>(response: Response): Promise<T> {
  if (response.redirected) throw new Error("Vuelve a iniciar sesión en DropFlex.");
  if (!response.headers.get("content-type")?.includes("application/json")) {
    throw new Error("DropFlex no pudo completar la comprobación de Shopify.");
  }
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? "No pudimos consultar Shopify.");
  return body;
}

export function TemplateUpdateNotice() {
  const [status, setStatus] = useState<TemplateStatus>();
  const [statusError, setStatusError] = useState<string>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const updating = useRef(false);
  const check = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    if (updating.current || check.current || document.visibilityState !== "visible") return;
    const controller = new AbortController();
    check.current = controller;
    try {
      const next = await readResponse<TemplateStatus>(await fetch(ENDPOINT, {
        cache: "no-store", signal: controller.signal,
      }));
      if (!controller.signal.aborted) {
        setStatus(next);
        setStatusError(undefined);
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        setStatusError(failure instanceof Error ? failure.message : "No pudimos comprobar el template en Shopify.");
      }
    } finally {
      if (check.current === controller) check.current = null;
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), POLL_MS);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      check.current?.abort();
      check.current = null;
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [refresh]);

  async function act() {
    if (updating.current || (status?.kind !== "available" && status?.kind !== "permissions")) return;
    const authorize = status.kind === "permissions";
    updating.current = true;
    check.current?.abort();
    check.current = null;
    setBusy(true);
    setError(undefined);
    setConfirmed(false);
    try {
      const payload = status.kind === "available"
        ? { action: "push", shop: status.shop, themeId: status.themeId, role: status.role, version: status.version }
        : { action: "authorize" };
      const response = await fetch(ENDPOINT, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
      });
      if (authorize) {
        const { url } = await readResponse<{ url: string }>(response);
        window.location.assign(url);
        return;
      }
      setStatus(await readResponse<TemplateStatus>(response));
      setConfirmed(true);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "No pudimos actualizar Shopify.");
    } finally {
      updating.current = false;
      setBusy(false);
      void refresh();
    }
  }

  if (!statusError && (status?.kind === "none" || (status?.kind === "current" && status.role === "MAIN"))) {
    return <span className="sr-only" role="status">{confirmed ? "Template actualizado en Shopify." : ""}</span>;
  }

  let title = statusError ? "No pudimos comprobar el template" : "Comprobando el template";
  let description: React.ReactNode;
  let action: React.ReactNode;
  if (status?.kind === "setup") {
    title = status.processing ? "Shopify está importando ShrineEnry" : "Importa ShrineEnry para enviar el template";
    description = status.activeTheme
      ? <>El tema activo es <strong className="font-medium text-foreground">{status.activeTheme}</strong>. Importa el ZIP de ShrineEnry a la biblioteca de temas de Shopify.</>
      : "Importa el ZIP de ShrineEnry a la biblioteca de temas de Shopify.";
    action = (
      <Button asChild className="h-10 w-full">
        <a href={`https://${status.shop}/admin/themes`} target="_blank" rel="noopener noreferrer">Abrir temas de Shopify</a>
      </Button>
    );
  } else if (status?.kind === "available") {
    title = status.installed ? "Hay una nueva versión del template" : "Template de DropFlex disponible";
    description = <>Envía la versión <span className="font-mono">{status.version.slice(0, 10)}</span> a <strong className="font-medium text-foreground">{status.themeName}</strong>{status.role === "UNPUBLISHED" ? ", en la biblioteca de temas" : ", el tema activo"}.</>;
    action = (
      <Button type="button" onClick={act} disabled={busy} className="h-10 w-full">
        {busy && <LoaderCircle aria-hidden="true" className="animate-spin" />}
        {busy ? "Enviando a Shopify…" : "Enviar template a Shopify"}
      </Button>
    );
  } else if (status?.kind === "permissions") {
    title = "Autoriza los temas de Shopify";
    description = "Da acceso a DropFlex para detectar y enviar actualizaciones del template.";
    action = (
      <Button type="button" onClick={act} disabled={busy} className="h-10 w-full">
        {busy && <LoaderCircle aria-hidden="true" className="animate-spin" />}
        {busy ? "Abriendo Shopify…" : "Autorizar en Shopify"}
      </Button>
    );
  } else if (status?.kind === "current" && status.role === "UNPUBLISHED") {
    title = "Template al día en Shopify";
    description = <><strong className="font-medium text-foreground">{status.themeName}</strong> está listo en la biblioteca de temas.</>;
    action = (
      <Button asChild variant="outline" className="h-10 w-full">
        <a href={`https://${status.shop}/admin/themes`} target="_blank" rel="noopener noreferrer">Ver en Shopify</a>
      </Button>
    );
  }

  return (
    <aside aria-label="Template de Shopify" className="pointer-events-none sticky bottom-0 z-40 flex justify-end px-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6">
      <Card className="pointer-events-auto max-h-[70svh] w-full max-w-sm space-y-3 overflow-y-auto p-4 shadow-lg">
        <div className="flex items-start gap-3" role="status">
          <Layers3 aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
          <div className="space-y-1.5">
            <CardTitle className="leading-snug">{title}</CardTitle>
            {description && <CardDescription className="break-words">{description}</CardDescription>}
          </div>
        </div>
        <FormAlert>{error ?? statusError}</FormAlert>
        {action}
        {(statusError || status?.kind === "setup") && (
          <Button type="button" variant="outline" onClick={refresh} className="h-10 w-full">
            Volver a comprobar
          </Button>
        )}
      </Card>
    </aside>
  );
}
