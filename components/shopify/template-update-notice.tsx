"use client";

import { LoaderCircle } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { FormAlert } from "@/components/ui/form-alert";
import type { TemplateStatus } from "@/lib/integrations/shopify-template";

const ENDPOINT = "/api/shopify/template";
const POLL_MS = 60_000;

async function readResponse<T>(response: Response): Promise<T> {
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? "No pudimos consultar Shopify.");
  return body;
}

export function TemplateUpdateNotice() {
  const [status, setStatus] = useState<TemplateStatus>();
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
      if (!controller.signal.aborted) setStatus(next);
    } catch {
      // Keep a previously detected update visible when Shopify can't be reached.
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
        ? { action: "push", shop: status.shop, themeId: status.themeId, version: status.version }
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

  if (status?.kind !== "available" && status?.kind !== "permissions") {
    return <span className="sr-only" role="status">{confirmed ? "Template actualizado en Shopify." : ""}</span>;
  }

  const permissions = status.kind === "permissions";
  return (
    <aside aria-label="Template de Shopify" className="pointer-events-none sticky bottom-0 z-40 flex justify-end px-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6">
      <Card className="pointer-events-auto max-h-[75svh] w-full max-w-sm space-y-3 overflow-y-auto p-4 shadow-lg">
        <div className="space-y-1.5" role="status">
          <CardTitle className="leading-snug">
            {permissions ? "Autoriza los temas de Shopify" : status.installed ? "Hay una nueva versión del template" : "Template de DropFlex disponible"}
          </CardTitle>
          <CardDescription className="break-words">
            {permissions
              ? "Da acceso a DropFlex para detectar y enviar actualizaciones del template."
              : <>Envía la versión <span className="font-mono">{status.version.slice(0, 10)}</span> al tema activo <strong className="font-medium text-foreground">{status.themeName}</strong>.</>}
          </CardDescription>
        </div>
        <FormAlert>{error}</FormAlert>
        <Button type="button" onClick={act} disabled={busy} className="h-10 w-full">
          {busy && <LoaderCircle aria-hidden="true" className="animate-spin" />}
          {permissions ? (busy ? "Abriendo Shopify…" : "Autorizar en Shopify") : (busy ? "Enviando a Shopify…" : "Enviar template a Shopify")}
        </Button>
      </Card>
    </aside>
  );
}
