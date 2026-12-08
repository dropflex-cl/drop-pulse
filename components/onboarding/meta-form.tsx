"use client";

import { useActionState, useEffect, useState } from "react";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { finishMeta, startMeta } from "@/app/onboarding/actions";
import { Button } from "@/components/ui/button";
import { FormAlert } from "@/components/ui/form-alert";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { SubmitButton } from "@/components/ui/submit-button";

type Asset = { id: string; name: string };
type Account = Asset & { currency: string };
type Pixels = { pixels?: Asset[]; error?: string };

export function MetaAuthorizeForm({ reconnect = false }: { reconnect?: boolean }) {
  const [state, action] = useActionState(startMeta, null);

  return (
    <form action={action} className="space-y-4">
      <FormAlert>{state?.error}</FormAlert>
      <SubmitButton
        variant={reconnect ? "outline" : "default"}
        className="h-10 w-full"
        pendingLabel="Abriendo Meta…"
      >
        {reconnect ? "Volver a autorizar" : "Autorizar en Meta"} <ArrowUpRight aria-hidden="true" />
      </SubmitButton>
    </form>
  );
}

export function MetaAssetsForm({ authorization, accounts, pages, defaultAccount }: {
  authorization: string;
  accounts: Account[];
  pages: Asset[];
  defaultAccount: string;
}) {
  const [state, action] = useActionState(finishMeta, null);
  const [account, setAccount] = useState(defaultAccount);
  const [page, setPage] = useState(pages[0]?.id ?? "");
  const [pixel, setPixel] = useState("");
  const [pixelResult, setPixelResult] = useState<Pixels | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!account) return;

    const abort = new AbortController();
    const params = new URLSearchParams({ account, authorization });
    fetch(`/api/onboarding/meta/pixels?${params}`, { signal: abort.signal })
      .then(async (response) => {
        const result: Pixels = await response.json();
        if (abort.signal.aborted) return;
        setPixelResult(result);
        setPixel(result.pixels?.[0]?.id ?? "");
      })
      .catch(() => {
        if (!abort.signal.aborted) setPixelResult({ error: "No pudimos cargar los píxeles." });
      });

    return () => abort.abort();
  }, [account, authorization, attempt]);

  const pixels = pixelResult?.pixels ?? [];
  const loadingPixels = Boolean(account && !pixelResult);
  let pixelPlaceholder = "Elige un píxel";
  if (loadingPixels) pixelPlaceholder = "Cargando píxeles…";
  else if (pixelResult?.error) pixelPlaceholder = "Píxeles no disponibles";
  else if (account && !pixels.length) pixelPlaceholder = "Esta cuenta no tiene píxeles";

  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="authorization" value={authorization} />
      <div className="space-y-2">
        <Label htmlFor="account">Cuenta publicitaria</Label>
        <Select id="account" name="account" required value={account} aria-invalid={state?.field === "account" || undefined}
          onChange={(event) => {
            setAccount(event.target.value);
            setPixelResult(null);
            setPixel("");
          }}
        >
          <option value="" disabled>Elige una cuenta</option>
          {accounts.map((asset) => (
            <option key={asset.id} value={asset.id}>ID {asset.id} · {asset.name} · {asset.currency}</option>
          ))}
        </Select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="page">Página de Facebook</Label>
        <Select id="page" name="page" required value={page} onChange={(event) => setPage(event.target.value)}
          aria-invalid={state?.field === "page" || undefined}
        >
          <option value="" disabled>Elige una página</option>
          {pages.map((asset) => (
            <option key={asset.id} value={asset.id}>ID {asset.id} · {asset.name}</option>
          ))}
        </Select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="pixel">Píxel</Label>
        <Select id="pixel" name="pixel" required value={pixel} onChange={(event) => setPixel(event.target.value)}
          disabled={!pixels.length} aria-busy={loadingPixels} aria-invalid={state?.field === "pixel" || undefined}
        >
          <option value="" disabled>{pixelPlaceholder}</option>
          {pixels.map((asset) => (
            <option key={asset.id} value={asset.id}>ID {asset.id} · {asset.name}</option>
          ))}
        </Select>
        <span role="status" className="sr-only">{loadingPixels ? pixelPlaceholder : null}</span>
        {pixelResult?.error && (
          <>
            <FormAlert>{pixelResult.error}</FormAlert>
            <Button type="button" variant="outline" size="sm" onClick={() => {
              setPixelResult(null);
              setAttempt(attempt + 1);
            }}>Reintentar</Button>
          </>
        )}
      </div>
      <FormAlert>{state?.error}</FormAlert>
      <SubmitButton className="h-10 w-full" disabled={!account || !page || !pixel} pendingLabel="Guardando conexión…">
        Finalizar configuración <ArrowRight aria-hidden="true" />
      </SubmitButton>
    </form>
  );
}
