import { z } from "zod";
import { DEFAULT_FILTERS, isAliExpressInput } from "./aliexpress";

export const REVIEW_PHOTOS_BUCKET = "product-references";
export const ALIEXPRESS_REVIEW_PREFIX = "aliexpress-";

export const reviewImportMessages = {
  invalid_link: "Pega un enlace o un ID de producto de AliExpress.",
  short_link: "No pudimos abrir ese enlace corto. Pega la dirección completa del producto.",
  unavailable: "AliExpress no devolvió las reseñas. Intenta de nuevo en unos minutos.",
  no_reviews: "Ese listado no tiene reseñas en AliExpress.",
  no_matches: "Ninguna reseña cumple los filtros. Prueba con otra calificación o desactiva «Solo con fotos».",
  interrupted: "La importación se interrumpió. Vuelve a intentarlo para importar las reseñas que faltan.",
  save_failed: "No se pudo completar la importación. Vuelve a intentarlo.",
  not_found: "Producto no encontrado.",
} as const;

export class ReviewImportError extends Error {
  constructor(public readonly code: keyof typeof reviewImportMessages) {
    super(reviewImportMessages[code]);
  }
}

export const reviewImportSchema = z.strictObject({
  product_id: z.uuid(),
  url: z.string().trim().max(2048).refine(isAliExpressInput, reviewImportMessages.invalid_link)
    .describe("Enlace completo o corto de AliExpress, o ID del artículo."),
  min_rating: z.union([z.literal(1), z.literal(4), z.literal(5)]).default(DEFAULT_FILTERS.minRating),
  photos_only: z.boolean().default(DEFAULT_FILTERS.photosOnly),
  translate: z.boolean().default(DEFAULT_FILTERS.translate),
});

export type ReviewImportInput = z.output<typeof reviewImportSchema>;

export type ReviewImportJob = {
  id: string;
  status: "running" | "succeeded" | "failed";
  step: "reading" | "saving";
  read_count: number;
  total_count: number | null;
  imported_count: number;
  skipped_count: number;
  source_average: number | null;
  source_total: number | null;
  source_photo_total: number | null;
  partial: boolean;
  error_code: keyof typeof reviewImportMessages | null;
};
