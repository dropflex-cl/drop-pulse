"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { FormAlert } from "@/components/ui/form-alert";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { DEFAULT_FILTERS, isAliExpressInput } from "@/lib/reviews/aliexpress";
import { reviewImportMessages, type ReviewImportJob } from "@/lib/reviews/contract";

type ImportResponse = { job?: ReviewImportJob | null; error?: string };

async function readResponse(response: Response) {
  const data: ImportResponse | null = await response.json().catch(() => null);
  if (response.redirected || response.status === 401) throw new Error("Vuelve a iniciar sesión para consultar las reseñas.");
  if (!response.ok || !data) throw new Error(data?.error ?? "No se pudo consultar la importación.");
  return data.job ?? null;
}

function importDetail(job: ReviewImportJob) {
  const imported = `${job.imported_count} ${job.imported_count === 1 ? "reseña importada" : "reseñas importadas"}`;
  const skipped = job.skipped_count ? ` · ${job.skipped_count} ${job.skipped_count === 1 ? "ya existía" : "ya existían"}` : "";
  if (job.status !== "running") return imported + skipped;
  const label = job.step === "reading" ? "Leyendo reseñas…" : "Guardando reseñas y fotos…";
  return job.total_count ? `${label} ${job.read_count} de ${job.total_count}` : label;
}

function progress(job: ReviewImportJob) {
  const share = job.total_count ? Math.min(job.read_count / job.total_count, 1) : 0;
  return job.step === "saving" ? 60 + share * 40 : job.total_count ? share * 60 : undefined;
}

export function ReviewImporter({ productId, initialJob }: { productId: string; initialJob: ReviewImportJob | null }) {
  const router = useRouter();
  const [job, setJob] = useState(initialJob);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [pollError, setPollError] = useState("");
  const endpoint = `/api/products/${productId}/reviews/import`;
  const running = job?.status === "running";

  useEffect(() => {
    if (!running) return;

    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const next = await readResponse(await fetch(endpoint, { cache: "no-store", signal: abort.signal }));
        if (abort.signal.aborted) return;
        setPollError("");
        setJob(next);
        if (next?.status !== "running") {
          router.refresh();
          return;
        }
      } catch (failure) {
        if (abort.signal.aborted) return;
        setPollError(failure instanceof Error ? failure.message : "No se pudo consultar la importación.");
      }
      timer = setTimeout(poll, 2000);
    }
    timer = setTimeout(poll, 1500);
    return () => {
      abort.abort();
      clearTimeout(timer);
    };
  }, [endpoint, router, running]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const url = String(data.get("url") ?? "");
    setError("");
    if (!isAliExpressInput(url)) {
      setError(reviewImportMessages.invalid_link);
      return;
    }
    setSubmitting(true);
    try {
      const next = await readResponse(await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url, min_rating: Number(data.get("min_rating")),
          photos_only: data.has("photos_only"), translate: data.has("translate"),
        }),
      }));
      setJob(next);
      if (next?.status !== "running") router.refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : reviewImportMessages.save_failed);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card className="shadow-none">
      <CardHeader>
        <h2 id="review-import-title" className="font-semibold">Importar desde AliExpress</h2>
      </CardHeader>
      <CardContent className="space-y-4">
        <form onSubmit={submit} aria-labelledby="review-import-title">
          <fieldset disabled={submitting || running} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="review-import-url">Enlace o ID de producto de AliExpress</Label>
              <Input id="review-import-url" name="url" required maxLength={2048} autoComplete="off" spellCheck={false} />
            </div>
            <div className="flex flex-wrap items-end gap-x-5 gap-y-3">
              <div className="space-y-2">
                <Label htmlFor="review-min-rating">Calificación mínima</Label>
                <Select id="review-min-rating" name="min_rating" defaultValue={String(DEFAULT_FILTERS.minRating)}>
                  <option value="1">Todas</option>
                  <option value="4">4 estrellas o más</option>
                  <option value="5">Solo 5 estrellas</option>
                </Select>
              </div>
              <Label className="flex min-h-9 items-center gap-2">
                <Checkbox name="photos_only" defaultChecked={DEFAULT_FILTERS.photosOnly} />
                Solo con fotos
              </Label>
              <Label className="flex min-h-9 items-center gap-2">
                <Checkbox name="translate" defaultChecked={DEFAULT_FILTERS.translate} />
                Preferir traducción al español
              </Label>
            </div>
            <Button type="submit">{submitting ? "Iniciando…" : "Importar reseñas"}</Button>
          </fieldset>
        </form>
        <FormAlert>{error || pollError || (job?.error_code && reviewImportMessages[job.error_code])}</FormAlert>
        {job && (job.status !== "failed" || job.imported_count > 0) && (
          <div className="space-y-2 text-sm" role="status" aria-live="polite">
            <p>{importDetail(job)}</p>
            {job.status === "succeeded" && job.source_average !== null && (
              <p className="text-muted-foreground">
                Promedio del listado en AliExpress {job.source_average.toLocaleString("es-CL")}/5
              </p>
            )}
            {running && (
              <progress className="block h-2 w-full accent-primary" aria-label="Avance de la importación"
                value={progress(job)} max={100} />
            )}
            {job.status === "succeeded" && job.partial && (
              <p className="text-muted-foreground">AliExpress dejó de responder durante la lectura. Puedes intentar importar las páginas restantes.</p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
