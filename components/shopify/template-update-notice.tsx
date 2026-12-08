"use client";

import { Layers3, LoaderCircle } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { FormAlert } from "@/components/ui/form-alert";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
  const [confirmed, setConfirmed] = useState<"updated" | "published">();
  const archiveId = useId();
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

  const act = useCallback(async (
    operation: "authorize" | "push" | "install" | "publish" | "finish",
    payload?: Record<string, string | null> | FormData,
  ) => {
    if (updating.current) return;
    updating.current = true;
    check.current?.abort();
    check.current = null;
    setBusy(true);
    setError(undefined);
    setConfirmed(undefined);
    let failed = false;
    try {
      const response = await fetch(ENDPOINT, {
        method: "POST",
        ...(payload instanceof FormData
          ? { body: payload }
          : { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: operation, ...payload }) }),
      });
      if (operation === "authorize") {
        const { url } = await readResponse<{ url: string }>(response);
        window.location.assign(url);
        return;
      }
      const next = await readResponse<TemplateStatus>(response);
      setStatus(next);
      setStatusError(undefined);
      if (next.kind === "current") {
        setConfirmed(operation === "push" ? "updated" : next.role === "MAIN" ? "published" : undefined);
      }
    } catch (failure) {
      failed = true;
      setError(failure instanceof Error ? failure.message : "No pudimos actualizar Shopify.");
    } finally {
      updating.current = false;
      setBusy(false);
      if (failed) void refresh();
    }
  }, [refresh]);

  const publishing = status?.kind === "publishing";
  useEffect(() => {
    if (!publishing || error) return;
    const timer = window.setInterval(() => void act("finish"), 5_000);
    return () => window.clearInterval(timer);
  }, [act, error, publishing]);

  function install(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (status?.kind !== "setup") return;
    const form = new FormData(event.currentTarget);
    form.set("shop", status.shop);
    form.set("activeThemeId", status.activeThemeId ?? "");
    void act("install", form);
  }

  function publishDraft() {
    if ((status?.kind !== "available" && status?.kind !== "current") || status.role !== "UNPUBLISHED") return;
    void act("publish", {
      shop: status.shop, themeId: status.themeId, version: status.version, activeThemeId: status.activeThemeId,
    });
  }

  if (!statusError && !error && (
    status?.kind === "none" || (status?.kind === "current" && status.role === "MAIN" && confirmed !== "published")
  )) {
    return <span className="sr-only" role="status">{confirmed === "updated" ? "Template actualizado en Shopify." : ""}</span>;
  }

  let title = statusError ? "No pudimos comprobar el template" : "Comprobando el template";
  let description: React.ReactNode;
  let action: React.ReactNode;
  if (status?.kind === "setup") {
    title = status.processing ? "Shopify está importando ShrineEnry" : "Instala y publica ShrineEnry";
    description = status.activeTheme
      ? <>Al publicar, ShrineEnry reemplazará a <strong className="font-medium text-foreground">{status.activeTheme}</strong> como tema visible de la tienda.</>
      : "ShrineEnry quedará visible para los compradores cuando Shopify termine de procesarlo.";
    action = !status.processing && (
      <form className="space-y-3" onSubmit={install}>
        <div className="space-y-1.5">
          <Label htmlFor={archiveId}>ZIP de ShrineEnry</Label>
          <Input id={archiveId} name="archive" type="file" accept=".zip,application/zip" required disabled={busy} className="h-auto py-2" />
        </div>
        <Button type="submit" disabled={busy} className="h-10 w-full">
          {busy && <LoaderCircle aria-hidden="true" className="animate-spin" />}
          {busy ? "Cargando ZIP en Shopify…" : "Instalar y publicar"}
        </Button>
      </form>
    );
  } else if (status?.kind === "available" && status.role === "MAIN") {
    title = status.installed ? "Hay una nueva versión del template" : "Template de DropFlex disponible";
    description = <>Envía la versión <span className="font-mono">{status.version.slice(0, 10)}</span> al tema activo <strong className="font-medium text-foreground">{status.themeName}</strong>.</>;
    action = (
      <Button type="button" onClick={() => void act("push", {
        shop: status.shop, themeId: status.themeId, role: status.role, version: status.version,
      })} disabled={busy} className="h-10 w-full">
        {busy && <LoaderCircle aria-hidden="true" className="animate-spin" />}
        {busy ? "Enviando a Shopify…" : "Enviar template a Shopify"}
      </Button>
    );
  } else if (status?.kind === "permissions") {
    title = "Autoriza los temas de Shopify";
    description = "Da acceso a DropFlex para detectar y enviar actualizaciones del template.";
    action = (
      <Button type="button" onClick={() => void act("authorize")} disabled={busy} className="h-10 w-full">
        {busy && <LoaderCircle aria-hidden="true" className="animate-spin" />}
        {busy ? "Abriendo Shopify…" : "Autorizar en Shopify"}
      </Button>
    );
  } else if ((status?.kind === "current" || status?.kind === "available") && status.role === "UNPUBLISHED") {
    title = status.kind === "current" ? "Tema listo para publicar" : "Actualiza y publica el tema";
    description = <><strong className="font-medium text-foreground">{status.themeName}</strong> quedará visible para los compradores{status.activeTheme ? <> en lugar de {status.activeTheme}</> : ""}.</>;
    action = (
      <Button type="button" onClick={publishDraft} disabled={busy} className="h-10 w-full">
        {busy && <LoaderCircle aria-hidden="true" className="animate-spin" />}
        {busy ? "Publicando…" : status.kind === "current" ? "Publicar tema" : "Actualizar y publicar"}
      </Button>
    );
  } else if (publishing) {
    title = "Publicando en Shopify";
    description = "DropFlex activará el tema cuando Shopify confirme que está listo.";
    if (error) {
      action = (
        <Button type="button" onClick={() => void act("finish")} disabled={busy} className="h-10 w-full">
          Reintentar publicación
        </Button>
      );
    }
  } else if (status?.kind === "current" && confirmed === "published") {
    title = "Tema publicado en Shopify";
    description = <><strong className="font-medium text-foreground">{status.themeName}</strong> está activo en tu tienda.</>;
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
        {(statusError || status?.kind === "setup" || (publishing && error)) && (
          <Button type="button" variant="outline" onClick={refresh} disabled={busy} className="h-10 w-full">
            Volver a comprobar
          </Button>
        )}
      </Card>
    </aside>
  );
}
