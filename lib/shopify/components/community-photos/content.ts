import * as z from "zod/v4";
import { defineComponent } from "../define";
import { pdpHeading } from "../_shared/pdp-content";

export const communityPhotos = defineComponent({
  id: "community-photos",
  name: "DropFlex · Comunidad",
  kind: "section",
  file: "sections/df-community-photos.liquid",
  metafield: { namespace: "dropflex", key: "community_photos", type: "json" },
  media: [{
    key: "community_photos_media",
    type: "list.file_reference",
    source: "Fotos reales de clientes con permiso de uso, seleccionadas por el comerciante.",
  }],
  imageSlots: [{
    key: "photos",
    label: "Fotos de la comunidad",
    min: 1,
    max: 8,
    ratio: "1:1",
    hint: "Usa fotos reales autorizadas que muestren el producto en el contexto de este ángulo.",
  }],
  placement: "Después de las preguntas frecuentes y antes del recordatorio de oferta.",
  objection: "¿Cómo se ve este producto cuando lo recibe y usa alguien como yo?",
  levers: ["Prueba social visual con contextos reconocibles para el comprador."],
  content: z.object({
    heading: pdpHeading,
    description: z.string().min(8).max(145).optional(),
    captions: z.array(z.string().max(42)).max(8).optional().describe("Texto de cada foto en el mismo orden. Usa texto vacío para omitir el pie."),
  }),
  realData: ["Fotos reales con permiso de uso y seleccionadas para esta variante."],
  rules: ["Relaciona el título con lo que se ve en las fotos o con el contexto del ángulo. Usa el mismo orden en que deben verse."],
  forbidden: ["Fotos generadas presentadas como fotos de clientes, cifras inventadas y resultados que la imagen no muestra."],
  examples: [{ heading: "Así lo organizan en sus escritorios" }, { heading: "Así se ve en las cocinas de nuestros clientes" }],
});
