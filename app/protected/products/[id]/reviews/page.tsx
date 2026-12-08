import { ArrowLeft } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { DropiProductLink } from "@/components/products/dropi-product-link";
import { ReviewImporter } from "@/components/products/review-importer";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FormAlert } from "@/components/ui/form-alert";
import { sessionUserId } from "@/lib/integrations/session";
import { integrationAdmin } from "@/lib/integrations/store";
import { ALIEXPRESS_REVIEW_PREFIX, REVIEW_PHOTOS_BUCKET } from "@/lib/reviews/contract";
import { getReviewImport, reviewBodyHtml } from "@/lib/reviews/import";
import { cleanHtml } from "@/lib/shopify/shrine/values.mjs";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Reseñas · DropFlex" };
const PAGE_SIZE = 24;

const statuses: Record<string, string> = { draft: "Borrador", published: "Publicada", hidden: "Oculta", placeholder: "Marcador" };
const reviewDate = new Intl.DateTimeFormat("es-CL", { dateStyle: "medium", timeZone: "UTC" });

type PageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ page?: string | string[] }>;
};

type SavedReview = {
  id: string;
  author: string | null;
  body_html: string | null;
  rating: number | null;
  date: string | null;
  status: string;
  product_review_media: { position: number; product_media: { storage_key: string | null } | null }[];
};

export default function Page(props: PageProps) {
  return (
    <Suspense fallback={<p role="status" className="text-sm text-muted-foreground">Cargando reseñas…</p>}>
      <ProductReviews {...props} />
    </Suspense>
  );
}

async function ProductReviews({ params, searchParams }: PageProps) {
  const [{ id }, userId, query] = await Promise.all([params, sessionUserId(), searchParams]);
  if (!userId) redirect("/auth/login");
  if (!z.uuid().safeParse(id).success) notFound();
  const db = await createClient();
  const { data: product, error: productError } = await db.from("products").select("title,dropi_product_url")
    .eq("id", id).eq("user_id", userId).maybeSingle();
  if (productError) return <FormAlert>No se pudo cargar el producto. Recarga la página.</FormAlert>;
  if (!product) notFound();

  const pageNumber = Number(query.page);
  const page = Number.isSafeInteger(pageNumber) && pageNumber >= 1 && pageNumber <= 100_000 ? pageNumber : 1;
  const base = `/protected/products/${id}/reviews`;
  const start = (page - 1) * PAGE_SIZE;
  const [initialJob, reviews] = await Promise.all([
    getReviewImport(userId, id),
    db.from("product_reviews").select(
      "id,author,body_html,rating,date,status,product_review_media(position,product_media(storage_key))", { count: "exact" },
    ).eq("product_id", id).like("id", ALIEXPRESS_REVIEW_PREFIX + "%")
      .order("date", { ascending: false, nullsFirst: false }).order("id").range(start, start + PAGE_SIZE - 1)
      .overrideTypes<SavedReview[], { merge: false }>(),
  ]);

  const photosByReview = new Map((reviews.data ?? []).map((review) => [review.id, review.product_review_media
    .toSorted((a, b) => a.position - b.position)
    .map(({ product_media }) => product_media?.storage_key)
    .filter((key): key is string => typeof key === "string" && key.startsWith(`${userId}/${id}/review-photo-`))]));
  const paths = [...new Set([...photosByReview.values()].flat())];
  const ids = [...photosByReview.keys()];
  const admin = integrationAdmin();
  const [signed, details] = await Promise.all([
    paths.length ? admin.storage.from(REVIEW_PHOTOS_BUCKET).createSignedUrls(paths, 3600) : null,
    ids.length ? admin.from("product_review_import_details").select("review_id,body_original,variant").eq("product_id", id).in("review_id", ids) : null,
  ]);
  const images = new Map(signed?.data?.map(({ path, signedUrl }) => [path, signedUrl]));
  const sourceDetails = new Map(details?.data?.map((detail) => [detail.review_id, detail]));

  return (
    <section className="mx-auto max-w-3xl space-y-5" aria-labelledby="reviews-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button asChild variant="ghost" size="sm">
          <Link href="/protected"><ArrowLeft aria-hidden="true" /> Productos</Link>
        </Button>
        <DropiProductLink url={product.dropi_product_url} title={product.title} />
      </div>
      <div>
        <h1 id="reviews-title" className="text-2xl font-semibold tracking-tight">Reseñas</h1>
        <p className="mt-1 break-words text-sm text-muted-foreground">{product.title}</p>
      </div>
      <ReviewImporter productId={id} initialJob={initialJob} />
      <section aria-labelledby="imported-reviews-title" className="space-y-3">
        <h2 id="imported-reviews-title" className="font-semibold">Reseñas importadas{reviews.count ? ` (${reviews.count})` : ""}</h2>
        <FormAlert>{reviews.error && "No se pudieron cargar las reseñas. Recarga la página."}</FormAlert>
        {signed?.error && <FormAlert>No se pudieron cargar las fotos de las reseñas.</FormAlert>}
        {reviews.data?.length === 0 && <p className="text-sm text-muted-foreground">
          {page > 1 ? "No hay reseñas en esta página." : "Todavía no hay reseñas de AliExpress para este producto."}
        </p>}
        {reviews.data?.length ? (
          <Card className="shadow-none">
            <ul role="list" className="divide-y">
              {reviews.data.map((review) => {
                const body = cleanHtml(review.body_html);
                const source = sourceDetails.get(review.id);
                return (
                  <li key={review.id} className="space-y-2 p-4">
                    <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
                      <span className="font-medium">{review.author}</span>
                      {review.rating != null && <span aria-label={`${review.rating} de 5 estrellas`}>{review.rating}/5</span>}
                      {review.date && <time className="text-muted-foreground" dateTime={review.date}>{reviewDate.format(new Date(review.date))}</time>}
                      <span className="text-muted-foreground">{statuses[review.status]}</span>
                    </p>
                    {source?.variant && <p className="break-words text-xs text-muted-foreground">{source.variant}</p>}
                    {body && <div className="break-words text-sm" dangerouslySetInnerHTML={{ __html: body }} />}
                    {source?.body_original && cleanHtml(reviewBodyHtml(source.body_original)) !== body && (
                      <details className="text-sm text-muted-foreground">
                        <summary className="cursor-pointer">Ver texto original</summary>
                        <p className="mt-1 break-words">{source.body_original}</p>
                      </details>
                    )}
                    <div className="flex flex-wrap gap-2">
                      {photosByReview.get(review.id)?.map((path, index) => {
                        const src = images.get(path);
                        return src && (
                          <Image key={path} src={src} alt={`Foto ${index + 1} de la reseña`} width={80} height={80}
                            unoptimized className="size-20 rounded-md object-cover" />
                        );
                      })}
                    </div>
                  </li>
                );
              })}
            </ul>
          </Card>
        ) : null}
        {(page > 1 || (reviews.count ?? 0) > start + PAGE_SIZE) && (
          <nav aria-label="Páginas de reseñas" className="flex gap-2">
            {page > 1 && <Button asChild variant="outline" size="sm">
              <Link href={page === 2 ? base : `${base}?page=${page - 1}`}>Anterior</Link>
            </Button>}
            {(reviews.count ?? 0) > start + PAGE_SIZE && <Button asChild variant="outline" size="sm">
              <Link href={`${base}?page=${page + 1}`}>Siguiente</Link>
            </Button>}
          </nav>
        )}
      </section>
    </section>
  );
}
