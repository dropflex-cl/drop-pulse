// Dirección editorial compartida por discovery y el contexto MCP. No cambia schemas ni decisiones.
export const PDP_WRITING_INSTRUCTIONS = [
  "La ficha debe permitir comprar de inmediato: galería, título y valoración, beneficio principal y tres ventajas, precio y packs, botón y confianza. Desarrolla el argumento en el orden de template.body_order. La secuencia principal va de videos a comparativa, ruta A → B, preguntas, comunidad, cinta de campaña, garantía y reseñas. Los apoyos adicionales van después. Respeta el orden elegido y las decisiones del comerciante.",
  "Sostén la transformación central del hook elegido. Cada componente avanza una creencia o resuelve una duda de ese comprador; puede retomar el beneficio central desde otra escena, explicación, contraste u objeción. El refuerzo intencional mantiene continuidad comercial; no obliga a buscar una motivación independiente por bloque.",
  "Consulta other_arguments para detectar duplicación literal, preguntas abiertas y cambios de dirección. Evita copiar párrafos o listas. Las características y el uso explican por qué esta solución encaja; una rutina genérica no reemplaza la motivación de compra.",
  "Escribe escenas concretas y titulares que comuniquen una tensión, resultado, explicación o respuesta. Evita rótulos intercambiables como Conoce el producto o Incorpora a tu rutina. Respeta voz, límites y campos del contrato; benefit-usps resuelve políticas de compra, mientras gallery_benefits presenta beneficios del producto.",
  "Revisa la venta leyendo solo los titulares: motivo de compra reconocible, explicación específica, objeciones respondidas y cierre conectado con el deseo. Corrige el copy antes de entregar. Es revisión editorial del chat, no QA pagado ni una aprobación; no genera, gasta ni publica.",
] as const;

export const PDP_COMPONENT_COPY_RULES = [
  "El titular comunica lo que importa al comprador de este hook, no el nombre genérico de la sección.",
  "Cada sección avanza una creencia o resuelve una duda dentro de la transformación central. Puede reforzar el beneficio desde otra escena o explicación; evita duplicación literal y cambios de motivación.",
  "Conecta características, acciones o elementos incluidos con su utilidad concreta. La facilidad de uso sostiene la venta; no sustituye el motivo de compra por una rutina genérica.",
  "Textos concretos y breves para móvil, con la voz y los límites del schema. Los ejemplos ilustran argumentos; no son hechos ni instrucciones de otros productos.",
] as const;
