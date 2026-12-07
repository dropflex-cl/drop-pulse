import * as z from "zod/v4";
import { defineComponent } from "../define";

const caption = z.string().min(3).max(40);

export const ugcSlider = defineComponent({
  id: "ugc-slider",
  name: "DropFlex · Videos UGC",
  kind: "section",
  file: "sections/df-ugc-slider.liquid",
  metafield: { namespace: "dropflex", key: "ugc_slider", type: "json" },
  media: [
    {
      key: "ugc_videos",
      type: "list.file_reference",
      source: "Videos que el comerciante sube en DropFlex (Shopify Files), con permiso de uso confirmado; nunca de la IA ni del proveedor presentados como clientes.",
    },
  ],
  placement: "Primera sección bajo la ficha y su oferta: prueba visual para el que duda, en el mismo formato vertical de los anuncios de Meta y TikTok de donde viene el tráfico.",
  objection: "¿Se ve igual en la vida real? ¿Funciona? ¿Me va a quedar? La duda de tangibilidad, máxima cuando las fotos son renders del proveedor.",
  levers: [
    "Demostración: ver a una persona común usándolo vale más que cualquier texto.",
    "Similitud: celular, luz casera, sin producción → «gente como yo», alta credibilidad.",
    "Familiaridad de formato: reels e historias; el comprador ya sabe cómo usarlo.",
    "Reproductor flotante en escritorio: sigue mirando mientras baja y compra; acorta la distancia entre prueba y acción.",
  ],
  content: z.object({
    review_ids: z.array(z.string().uuid().nullable()).max(10).optional().describe("Reseña real por video y posición, cuando se conoce su autor. Usa null para dejar el video sin nombre ni estrellas."),
    script_ids: z.array(z.string().uuid()).max(10).refine((ids) => new Set(ids).size === ids.length, "No repitas videos.").optional().describe("IDs de video_scripts con video final aprobado de este producto, en el orden de captions. Consulta get_ugc_content. En variantes selecciona los videos correspondientes a su ángulo y hook."),
    heading: z
      .string()
      .min(8)
      .max(48)

      .refine((s) => !s.includes("+"), { message: "heading: sin «+» inflado" })
      .optional()
      .describe("Opcional. Sin cifra: describe el contenido («Así lo usan quienes ya lo tienen»). Con cifra compartida: «**{count} reseñas** de compradores». **…** resalta en el color de acento."),
    captions: z
      .array(caption.describe("≤ 40 caracteres: lo que se ve o el uso («Se ajusta en segundos», «Debajo de la ropa»). Sin cifras ni resultados."))
      .max(10)
      .optional()
      .describe("Un texto corto por video, en el mismo orden de los videos subidos (índice 0 = primer video)."),
  }),
  realData: [
    "Videos y pósters: product.metafields.dropflex.ugc_videos (list.file_reference) que sube el comerciante; los ajustes de video del bloque son el respaldo.",
    "{count} y {rating} usan la valoración compartida editable de review-stars, publicada en review_summary. No exige un mínimo de reseñas ni importación, verificación o conexión con Google.",
    "Aviso «Incluye contenido patrocinado»: lo declara el comerciante en el bloque.",
  ],
  rules: [
    "Título opcional, ≤ 48 caracteres: sin cifra, una frase que describe el contenido; con cifra, {count} + el sustantivo exacto de lo que se cuenta («reseñas de compradores»).",
    "Textos por video: describen la acción o el contexto visible, ≤ 40 caracteres, tuteo, sin emojis ni exclamaciones.",
    "script_ids vincula videos finales disponibles de DropFlex; no aporta URLs ni archivos.",
    "Si no conoces el contenido de un video, omite captions: mejor sin texto que un texto que no calza.",
  ],
  forbidden: [],
  examples: [
    {
      heading: "**{count} reseñas** de compradores",
      captions: ["Se pone en segundos", "En la oficina, bajo la camisa", "Así viene en la caja"],
    },
    {
      heading: "Así lo usan quienes ya lo tienen",
    },
  ],
});
