# Plantilla de producto de DropFlex

La estructura editorial sigue la guía de Ecom Nation para una página de respuesta directa. Petspup aporta la referencia de ejecución de la comunidad, las transiciones entre secciones y la barra fija. El montaje de la guía general pone la comparativa después de la demostración. El ejemplo publicado la sitúa antes de la ruta A → B.

La instalación usa `lib/shopify/themes/DropPulse/templates/product.json`. El template y los contratos de `lib/shopify/components` determinan la composición y los datos. Las secciones anteriores siguen disponibles y conservan sus identificadores, contenido y archivos.

| Parte | Composición | Datos |
| --- | --- | --- |
| Compra | Barra de evento, galería, título y valoración, bajada y tres beneficios, precio y packs, botón y apoyos de confianza. | Campaña y políticas efectivas, valoración compartida, listing y oferta guardada. |
| Prueba | Video, problema, mecanismo, antes y después. | Videos guardados, textos del ángulo y fotos asignadas a sus variantes. |
| Cierre | Comparativa, preguntas, comunidad, cinta de oferta, garantía y testimonios. | Comparación y FAQ por variante, fotos reales autorizadas, evento con término real, condiciones y testimonios. |

El modo landing, su navegación y atribución, la paleta de DropFlex, la barra fija y los packs de EasySell usan las integraciones del tema actual. Los separadores y destacados usan las superficies y el movimiento de DropFlex.

## MCP

`get_component_generation_context` y `get_pdp_completion_report` devuelven `template.body_order` y `template.gallery_roles`. `get_landing_content` devuelve el contrato de la sección. `save_landing_content` guarda las versiones de contenido con `angle_id` y `hook_id`. Las fotos y el orden de cada versión se conservan al actualizar el texto.

- Galería general: una portada y hasta nueve imágenes ordenadas. Para una galería de campaña, usa los slots `cover` y `gallery` del destino `landing_component` de `listing`, con la clave de contenido correspondiente. Liquid usa el carrusel existente con esos archivos, incluida la galería general como respaldo. La vista previa selecciona la misma variante. Los roles describen portada y oferta, problema, señales, beneficio, mecanismo, dos demostraciones, prueba social, uso y garantía.
- Comunidad: `community-photos` guarda el titular y admite hasta ocho fotos reales autorizadas en el slot `photos` por variante. El tema muestra la comunidad cuando tiene fotos. El catálogo y el reporte indican los destinos pendientes.
- Videos: `ugc-slider` usa los videos de `script_ids` en orden. El mismo tipo de bloque sigue disponible para plantillas personalizadas que lo colocan dentro de la ficha.
- Oferta transversal: la barra superior y la cinta del cuerpo usan el mismo evento. Se apagan al vencer. El precio, el cobro y las políticas salen de las fuentes operativas.

## Actualizar una tienda existente

La actualización reemplaza los templates con huellas históricas sin ediciones y migra las fichas con la estructura anterior reconocible, conservando ajustes y secciones desactivadas. Para composiciones personalizadas, la transición respeta su orden. Los componentes nuevos se instalan como código del tema. Actualizar el tema y publicar el contenido son acciones independientes.
