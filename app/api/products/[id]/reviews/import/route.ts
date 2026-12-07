import { z } from "zod";
import { sessionUserId } from "@/lib/integrations/session";
import { reviewImportMessages, reviewImportSchema, ReviewImportError } from "@/lib/reviews/contract";
import { getReviewImport, startReviewImport } from "@/lib/reviews/import";

export const maxDuration = 300;

type Context = { params: Promise<{ id: string }> };

function json(data: object, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

function importError(error: unknown) {
  if (error instanceof ReviewImportError) return json({ error: error.message }, error.code === "not_found" ? 404 : 400);
  console.error("Review import request failed", error);
  return json({ error: reviewImportMessages.save_failed }, 500);
}

export async function POST(request: Request, { params }: Context) {
  const [{ id }, userId] = await Promise.all([params, sessionUserId()]);
  if (!userId) return json({ error: "Vuelve a iniciar sesión para importar reseñas." }, 401);

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Revisa los datos de la importación." }, 400);
  const input = reviewImportSchema.safeParse({ ...body, product_id: id });
  if (!input.success) {
    const invalidUrl = input.error.issues.some((issue) => issue.path[0] === "url");
    return json({ error: invalidUrl ? reviewImportMessages.invalid_link : "Revisa los datos de la importación." }, 400);
  }

  try {
    const { job, created } = await startReviewImport(userId, input.data);
    return json({ job }, created ? 202 : 200);
  } catch (error) {
    return importError(error);
  }
}

export async function GET(_request: Request, { params }: Context) {
  const [{ id }, userId] = await Promise.all([params, sessionUserId()]);
  if (!userId) return json({ error: "Vuelve a iniciar sesión para consultar la importación." }, 401);
  if (!z.uuid().safeParse(id).success) return json({ error: reviewImportMessages.not_found }, 404);

  try {
    return json({ job: await getReviewImport(userId, id) });
  } catch (error) {
    return importError(error);
  }
}
