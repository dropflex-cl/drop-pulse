"use client";

import { pdpRating } from "@/lib/copy/pdp-rating";
import { Button } from "@/components/df";
import { placeComponentImage } from "@/lib/copy/image-positions";
import { storefrontPreview } from "@/components/store-preview/registry";
import { StoreFrame } from "@/components/store-preview/store-frame";
import { DrawerDescription, DrawerTitle } from "@/components/ui/drawer";
import { formFields } from "@/lib/copy/form";
import { LISTING } from "@/lib/copy/listing";
import {
  baseContentSchema,
  isEmptyContent,
  strictSchema,
} from "@/lib/copy/page-schema";
import { componentName } from "@/lib/copy/page-ui";
import {
  contentVariants,
  isVariants,
  selectVariant,
  type LandingSelection,
} from "@/lib/copy/variants";
import { componentById, componentImageSlots } from "@/lib/shopify/components/catalog";
import type { StoreFacts } from "@/lib/store-preview/facts";
import type { CatalogImage, ImagePick, PageComponentView } from "@/lib/types";
import { useMemo, useState } from "react";
import { ComponentForm } from "./component-form";
import { LandingVariantPicker } from "./landing-variant-picker";
import { SlotImagePicker } from "./slot-image-picker";

// La hoja de edición de un componente o de la ficha: la vista previa arriba (se actualiza mientras
// escribes), sus campos y, si lleva fotos, el selector del catálogo del producto. Guardar conserva la elección y la visibilidad
// y usar en la página. Valida con el mismo esquema que el servidor.

/** Las fotos elegidas por espacio, como URLs (lo que recibe la vista previa). */
export function imagesBySlot(
  picks: ImagePick[],
  catalog: CatalogImage[],
  component = "",
): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const p of picks) {
    const img = catalog.find((i) => i.source === p.source && i.id === p.id);
    if (img) placeComponentImage(out, component, p, img.src);
  }
  return out;
}

export interface ComponentEditorProps {
  view: PageComponentView;
  selection?: LandingSelection;
  facts: StoreFacts;
  videos?: { id: string; name: string }[];
  accent: string | null;
  catalog: CatalogImage[];
  imagesHref: string;
  saving: boolean;
  error?: string;
  onCancel: () => void;
  onSave: (patch: {
    content: unknown;
    images?: ImagePick[];
    expected_id?: string;
    expected_updated_at?: string;
  }) => void;
}

export function ComponentEditor({
  view,
  selection = {},
  facts,
  videos,
  accent,
  catalog,
  imagesHref,
  saving,
  error,
  onCancel,
  onSave,
}: ComponentEditorProps) {
  const [expected] = useState({
    expected_id: view.id,
    expected_updated_at: view.updatedAt,
  });
  const [activeSelection, setActiveSelection] =
    useState<LandingSelection>(selection);
  const listing = view.component === LISTING;
  const def = componentById(view.component);
  const eligibleImages = ["before-after", "expert-endorsement"].includes(
    view.component,
  )
    ? catalog.filter((i) => i.source === "reference")
    : catalog;
  const [draft, setDraft] = useState<unknown>(() =>
    structuredClone(view.content),
  );
  const [picks, setPicks] = useState<ImagePick[]>(view.images);
  const Preview = storefrontPreview(view.component);
  const variant = selectVariant(draft, activeSelection);
  const slots = componentImageSlots(view.component, variant.content);
  const imageOnly = (variant.content as { display_mode?: string } | null)?.display_mode === "image_only";
  const fields = useMemo(
    () => formFields(baseContentSchema(view.component)!).filter(field => !["use-cases", "usage-steps"].includes(view.component)
      || (imageOnly ? ["display_mode", "image_alt"].includes(field.key) : field.key !== "image_alt")),
    [view.component, imageOnly],
  );
  const previewFacts = view.component === "review-stars" ? { ...facts, ...pdpRating([{ id: "review-stars", content: draft }, { id: "stats-with-image", content: { rating: facts.rating ?? undefined, count: facts.count } }], [], activeSelection) } : facts;
  const activePicks = variant.images ?? picks;
  const updateDraft = (content: unknown) => {
    const clean = isEmptyContent(content)
      ? Object.fromEntries(
          Object.entries(content as Record<string, unknown>).filter(
            ([key]) => key !== "state",
          ),
        )
      : content;
    setDraft(
      isVariants(draft)
        ? draft.map((v) =>
            v.key === variant.key ? { ...v, content: clean } : v,
          )
        : clean,
    );
  };
  const updatePicks = (images: ImagePick[]) => {
    if (isVariants(draft))
      setDraft(
        draft.map((v) => (v.key === variant.key ? { ...v, images } : v)),
      );
    else setPicks(images);
  };

  const errors = useMemo(() => {
    const parsed = strictSchema(view.component)!.safeParse(draft);
    const map = new Map<string, string>();
    if (!parsed.success)
      for (const i of parsed.error.issues)
        if (!map.has(i.path.join("."))) map.set(i.path.join("."), i.message);
    return map;
  }, [draft, view.component]);
  const visibleErrors = new Map<string, string>();
  const prefix = isVariants(draft)
    ? `${draft.findIndex((v) => v.key === variant.key)}.content.`
    : "";
  for (const [path, message] of errors)
    if (!prefix || path.startsWith(prefix))
      visibleErrors.set(prefix ? path.slice(prefix.length) : path, message);
  const name = componentName(view.component);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-col gap-0.5 px-4 pt-2 pb-3">
        <DrawerTitle className="text-heading">
          {listing ? "Editar la ficha" : `Editar ${name}`}
        </DrawerTitle>
        <DrawerDescription className="text-caption text-muted-foreground">
          {listing
            ? "Lo que ve el comprador arriba del precio y en Google."
            : "Así se ve en tu tienda. Cambia los textos o las fotos y guarda."}
        </DrawerDescription>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        {isVariants(draft) ? (
          <div className="pb-4">
            <LandingVariantPicker
              variants={contentVariants(draft)}
              selection={activeSelection}
              onChange={setActiveSelection}
            />
            <p className="mt-2 text-caption text-muted-foreground">
              Los cambios de esta versión se guardan junto con las demás.
            </p>
          </div>
        ) : null}
        <div className="sticky top-0 z-1 -mx-4 bg-background px-4 pb-3">
          <div
            role="region"
            aria-label={`Vista previa de ${name}`}
            tabIndex={0}
            className="max-h-44 overflow-y-auto rounded-md border outline-none focus-visible:ring-2 focus-visible:ring-ring lg:max-h-96"
          >
            <StoreFrame accent={accent} scale={0.85}>
              <div className={def?.kind === "block" ? "p-4" : undefined}>
                <Preview
                  content={variant.content}
                  facts={previewFacts}
                  images={imagesBySlot(activePicks, eligibleImages, view.component)}
                />
              </div>
            </StoreFrame>
          </div>
        </div>

        <div className="flex flex-col gap-6 pt-2">
          <p className="text-caption text-muted-foreground">
            Las palabras entre llaves, como {"{count}"} o {"{min}"}, las
            reemplaza tu tienda con datos reales: reseñas, plazos y políticas.
          </p>
          <ComponentForm
            fields={fields}
            value={variant.content}
            onChange={updateDraft}
            errors={visibleErrors}
            reviews={facts.reviews}
            verifiedFacts={facts.verifiedFacts}
            videos={videos}
          />
          {slots.length ? (
            <div className="flex flex-col gap-3 border-t pt-5">
              <h3 className="text-heading">Fotos</h3>
              <SlotImagePicker
                slots={slots}
                picks={activePicks}
                images={eligibleImages}
                onChange={updatePicks}
                imagesHref={imagesHref}
              />
            </div>
          ) : null}
        </div>
      </div>

      <div className="flex flex-col gap-2 border-t bg-background px-4 pt-3 pb-[calc(var(--space-3)+env(safe-area-inset-bottom))]">
        {error || errors.size ? (
          <p role="alert" className="text-label font-normal text-destructive">
            {error ??
              (errors.size === 1
                ? "Corrige el campo marcado para guardar."
                : `Corrige los ${errors.size} campos marcados para guardar.`)}
          </p>
        ) : null}
        <div className="flex gap-2">
          <Button
            variant="secondary"
            className="flex-1"
            onClick={onCancel}
            disabled={saving}
          >
            Cancelar
          </Button>
          <Button
            variant="primary"
            className="flex-1"
            icon="check"
            loading={saving}
            disabled={errors.size > 0}
            onClick={() =>
              onSave({
                ...expected,
                content: draft,
                images: slots.length && !isVariants(draft) ? picks : undefined,
              })
            }
          >
            Guardar cambios
          </Button>
        </div>
      </div>
    </div>
  );
}
