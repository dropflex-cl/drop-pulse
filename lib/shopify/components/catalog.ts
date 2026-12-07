// Registro de los componentes de conversión. La app lo usa para saber qué metafields publicar y
// qué pedirle a la IA; el test exige que cada carpeta de lib/shopify/components esté aquí.
// Orden: el de la página (columna del producto de arriba abajo, luego las secciones).

import { GALLERY_MAX } from "@/lib/page-images/catalog";
import type { ConversionComponent, ImageSlot } from "./define";
import { benefitDoubleBox } from "./benefit-double-box/content";
import { benefitUsps } from "./benefit-usps/content";
import { comparisonTable } from "./comparison-table/content";
import { faqAndText } from "./faq-and-text/content";
import { gifStrip } from "./gif-strip/content";
import { imageWithBenefits } from "./image-with-benefits/content";
import { instaStory } from "./insta-story/content";
import { inventory } from "./inventory/content";
import { painBlock } from "./pain-block/content";
import { reviewSlider } from "./review-slider/content";
import { reviewStars } from "./review-stars/content";
import { reviewWall } from "./review-wall/content";
import { scrollingBenefits } from "./scrolling-benefits/content";
import { shippingTimeline } from "./shipping-timeline/content";
import { statsWithImage } from "./stats-with-image/content";
import { ugcSlider } from "./ugc-slider/content";

import { productIncludes } from "./product-includes/content";
import { usageSteps } from "./usage-steps/content";
import { useCases } from "./use-cases/content";
import { imageOnlyPdpSlot } from "./_shared/pdp-content";
import { beforeAfter } from "./before-after/content";
import { resultsTimeline } from "./results-timeline/content";
import { communityPhotos } from "./community-photos/content";
import { customerStories } from "./customer-stories/content";
import { expertEndorsement } from "./expert-endorsement/content";
import { mechanism } from "./mechanism/content";
import { guarantee } from "./guarantee/content";
import { offerSummary } from "./offer-summary/content";

export const CATALOG: ConversionComponent[] = [
  // Columna del producto
  reviewStars,
  benefitUsps,
  inventory,
  shippingTimeline,
  benefitDoubleBox,
  gifStrip,
  reviewSlider,
  ugcSlider,
  // Recorrido publicado por defecto (templates/product.json).
  scrollingBenefits,
  painBlock,
  imageWithBenefits,
  mechanism,
  useCases,
  beforeAfter,
  statsWithImage,
  resultsTimeline,
  usageSteps,
  productIncludes,
  instaStory,
  customerStories,
  communityPhotos,
  reviewWall,
  expertEndorsement,
  comparisonTable,
  guarantee,
  faqAndText,
  offerSummary,
];

export const componentById = (id: string) => CATALOG.find((c) => c.id === id);

const listingImages: ImageSlot[] = [
  { key: "cover", label: "Portada", min: 0, max: 1, ratio: "1:1", hint: "Presenta el producto y la oferta para esta dirección." },
  { key: "gallery", label: "Galería", min: 0, max: GALLERY_MAX, ratio: "1:1", hint: "Desarrolla el ángulo con imágenes en el orden del template." },
];

/** Requisitos del modo vigente; cambiarlo conserva las asignaciones existentes. */
export function componentImageSlots(id: string, content?: unknown) {
  if (id === "listing") return listingImages;
  const slots = componentById(id)?.imageSlots ?? [];
  return imageOnlyPdpSlot(id, content)
    ? slots.map(slot => ({ ...slot, min: 1 }))
    : slots;
}
