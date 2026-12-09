# MCP de productos de DropFlex

El servidor Streamable HTTP está en `/api/mcp`. Guarda el documento definido en [product.json](product.json) en las tablas de Supabase. Los archivos de medios se cargan a Storage y se guardan como referencias en el documento.

## Conexión

DropFlex usa OAuth 2.1 de Supabase con código de autorización, PKCE S256 y renovación de tokens. El cliente descubre OAuth desde `/api/mcp`. La persona inicia sesión en DropFlex y aprueba el acceso a su catálogo durante 30 días. Puede incluir permiso para crear y editar productos, que comienza desmarcado. **Conexiones MCP** muestra los accesos y permite revocarlos.

### Configuración local

1. Aplica las migraciones de Supabase y ejecuta el stack con el `supabase/config.toml` de este repositorio. El archivo activa el servidor OAuth y el hook `public.mcp_custom_access_token_hook` en local. Si el stack ya estaba activo antes del cambio, reinícialo conservando sus volúmenes para cargar la configuración.
2. Configura `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` y `SUPABASE_SERVICE_ROLE_KEY` para esa misma instancia. Define `OAUTH_STATE_SECRET` con al menos 32 caracteres. La Site URL de Supabase y `APP_URL` deben usar el mismo origen. Para la configuración local de este repositorio, usa `APP_URL=http://127.0.0.1:3000`.
3. Define `MCP_RESOURCE_URL=http://127.0.0.1:3000/api/mcp` y `MCP_ENABLED=true`, luego inicia DropFlex con `npm run dev`. El cliente debe enviar esa misma URL en el parámetro OAuth `resource`.
4. Registra el cliente OAuth público en Supabase con sus URI de redirección exactas, códigos de autorización y refresh tokens. Usa el ID registrado en el cliente MCP. El registro dinámico queda deshabilitado, como en Drop Pulse. [OAuth en Supabase](https://supabase.com/docs/guides/auth/oauth-server/getting-started).

El flujo reemplaza la configuración manual con `DROPFLEX_ACCESS_TOKEN`. Los tokens de sesión normales de DropFlex se rechazan en `/api/mcp`. El JWT delegado tiene audiencia exclusiva del recurso y un rol sin acceso directo a las API de Supabase. Cada operación de producto valida el permiso vigente y aplica las políticas RLS del dueño. Los clientes pueden inicializar el protocolo y descubrir los nombres, esquemas y metadatos OAuth de las herramientas sin token. Leer recursos o ejecutar herramientas requiere un token delegado válido. Una conexión de solo lectura recibe las herramientas habilitadas para ese permiso al listar con su token.

### Activación en un despliegue

Aplica primero la migración en la instancia de DropFlex. Configura la Site URL con el origen HTTPS de la aplicación, habilita el hook de access token y verifica que el proyecto firme JWT asimétricos ES256 o RS256. Luego habilita el servidor OAuth con ruta de autorización `/oauth/consent`, registra el cliente y configura las variables del paso 2 y 3 con las URLs del despliegue. `MCP_ALLOWED_ORIGINS` admite orígenes adicionales separados por comas para clientes web. Verifica discovery, consentimiento, renovación, aislamiento y revocación en ese entorno antes de conectar cuentas reales.

Cuando un cliente aparece con acceso inactivo, revoca la conexión desde `/oauth/connections` y vuelve a conectarlo. Esto elimina el consentimiento anterior para que el cliente vuelva a pedir permiso. Para desactivar la integración, apaga `MCP_ENABLED`. Mantén el hook instalado mientras el servidor OAuth siga activo.

En ChatGPT, la instalación del plugin y el permiso que ves en Conexiones MCP son estados distintos. Si la conexión OAuth sigue activa pero ChatGPT informa que el plugin no está instalado, abre **Plugins → Personal** con la misma cuenta para instalarlo. Tras desplegar cambios de herramientas, abre su ficha, selecciona **Refresh** si está disponible y prueba en un chat nuevo. Si un cliente web envía `Origin: https://chatgpt.com`, agrega ese origen exacto a `MCP_ALLOWED_ORIGINS` en el despliegue. El permiso OAuth se sigue validando para todas las operaciones.

## Operaciones

| Operación | Entrada | Resultado |
| --- | --- | --- |
| Recurso `dropflex://products/schema` | URI | JSON Schema del producto. |
| `list_products` | `page_size` opcional de 1 a 50 (20 por defecto) y `cursor` para continuar. | `products` con `product_id`, título y handle de los productos propios guardados. Usa `next_cursor` hasta que devuelva `null`. Disponible con permiso de lectura. |
| `get_product` | `product_id` en formato UUID | Documento reconstruido, con `updated_at`. La lectura está limitada a los productos del usuario. |
| `save_product` | `product` completo. Para un reemplazo, también `expected_updated_at` de la última lectura. | `product_id` y el nuevo `updated_at`. |
| `get_product_pricing` | `product_id`. Agrega `pricing` para calcular una vista previa. | Moneda, supuestos por defecto, `updated_at` y plan guardado o calculado. |
| `save_product_pricing` | `product_id`, `pricing` y `expected_updated_at` de la última lectura. | Nuevo `updated_at` y plan calculado y guardado. |
| `import_aliexpress_reviews` | `product_id` y `url` del artículo de AliExpress. Admite `min_rating`, `photos_only` y `translate`. | Importación en segundo plano con su identificador y estado. Requiere permiso de escritura. |
| `get_product_review_import` | `product_id`. | Avance, resultado y cantidades de la última importación del producto. |
| `prepare_product_image_upload` | `product_id` existente, `mime_type` y `size_bytes`. | URL temporal para el original y referencia WebP para `pdp.media`. Requiere permiso de escritura. |

Para crear, envía un UUID nuevo y omite `expected_updated_at`. Si el producto ya existe, lee su documento antes de editar. Para un producto importado del catálogo con una PDP todavía vacía, conserva sus identificadores y completa las secciones requeridas antes de guardar. `save_product` reemplaza el documento completo, incluidas sus colecciones. Para conservar contenido existente, inclúyelo en el documento enviado.

El guardado valida el JSON, conserva el orden de las colecciones y usa una transacción bajo las políticas de propiedad de Supabase. Un conflicto o una referencia inválida revierte el cambio. El usuario y las marcas de tiempo del registro los administra Supabase. La lectura usa la representación canónica de las tablas: omite valores nulos y puede omitir colecciones opcionales vacías, devuelve las fechas en formato de Postgres y presenta los precios de la variante predeterminada cuando existe.

El documento puede incluir los campos de solo lectura `pricing` y `dropi_product_url` devueltos por `get_product`. `save_product` conserva los valores registrados. Cambia el plan con `save_product_pricing` y sincroniza el enlace mediante el catálogo de Shopify.

## Resumen de compra

Agrega las secciones `identity`, `benefits` y `pricing_packs` en ese orden dentro de `product_main`. Define una valoración en `identity.content.rating_summary` si tienes un valor que mostrar. Si incluyes `label`, escribe la leyenda completa que debe acompañar a las estrellas.

Guarda cada beneficio en `benefits.content.items` con un `id` y un `text`. Usa `icon.symbol` para un emoji o símbolo e `icon.image_id` para una imagen de `pdp.media`. El MCP conserva el orden de los elementos. También admite `source_html` para contenido anterior cuando `items` está vacío.

Guarda el texto de oferta en `pricing_packs.content.native_badge.text` y sus iconos opcionales en `badge_icons`. Usa `[percentage]` o `[amount]` para mostrar un ahorro calculado con el precio y el tachado vigentes. Un texto fijo se muestra tal como se configuró. `presentation.main_product_price.displayed_badge` permite usar el badge de descuento del tema u ocultar el badge de oferta.

## Imágenes de galería

1. Por cada archivo PNG, JPEG o WebP de hasta 8 MiB, llama `prepare_product_image_upload` para obtener `upload_url`, `method`, `headers`, `media_id` y `media`.
2. Envía los bytes originales con `PUT` y el `Content-Type` devuelto. El original llega a un bucket privado de carga temporal.
3. Incorpora `media` en `pdp.media[media_id]` y agrega `alt`. Usa el mismo ID en la sección `gallery` y selecciona la portada con `featured_item_id`.
4. Guarda con `save_product` y la revisión vigente. DropFlex convierte cada carga nueva a WebP, limita el lado más largo a 2400 px sin ampliar la imagen y guarda sus dimensiones finales. El WebP se guarda en el bucket privado `product-gallery` y se retira el original de la carga temporal. Si el archivo falta, es inválido o pertenece a otro producto, no se guarda la ficha. El publicador de Shopify sigue resolviendo sus propios IDs de Shopify Files al preparar el tema.

La carga requiere las migraciones `20261208160000_product_gallery_uploads.sql` y `20261208170500_compress_product_gallery_uploads.sql`.

## Precio y packs

Antes de calcular una vista previa o guardar un plan, pregunta cuánto paga el comerciante al proveedor por una unidad y envía ese importe en `pricing.unit_cost`. La moneda sale del producto. Los importes están en unidades de moneda. Las tasas de confirmación y entrega deben ser mayores que 0 y llegar hasta 100 %. El descuento admite de 0 a 95 %.

| Campo | Significado |
| --- | --- |
| `unit_cost` | Precio por unidad que cobra el proveedor. Obligatorio en cada cálculo. |
| `avg_shipping_cost` | Despacho por pedido enviado. Valor por defecto de 9.000 en CLP. |
| `purchase_cost_limit` | Costo objetivo de anuncios por pedido recibido. Valor por defecto de 5.000 en CLP. |
| `confirmation_rate`, `delivery_rate` | Porcentaje de pedidos que se confirman y porcentaje de confirmados que se entregan. Ambos parten en 75 %. |
| `extra_unit_discount` | Descuento sobre cada unidad adicional. Parte en 50 %. |
| `sale_price`, `compare_at_price` | Precio manual de una unidad y tachado opcional. Si se omite el primero, se usa el sugerido. |

El cálculo de Drop Pulse divide el costo de anuncios por la probabilidad de confirmar y entregar, y el despacho por la tasa de entrega. A esa suma le agrega el costo del proveedor por cada unidad. Para calcular la oferta de 2 y 3 unidades, mantiene el precio de la primera unidad, aplica el descuento a las adicionales y redondea al final comercial de la moneda. Cada pack devuelve precio, mínimo, ganancia, margen, precio por unidad y ahorro. La recomendación avanza hasta el último pack de ganancia positiva y creciente frente al pack anterior.

Para aplicar una oferta a la ficha, usa `plan.sale_price` en el precio de una unidad y los precios calculados de `plan.packs` en los packs elegidos del documento guardado con `save_product`. Prepara el proveedor de descuentos de Shopify que corresponda para las ofertas por cantidad.

## Reseñas de AliExpress

En el catálogo de DropFlex, abre **Reseñas** en el producto y pega el enlace o el ID del artículo de AliExpress. El MCP acepta la misma entrada. Por defecto importa 4 estrellas o más y prefiere la traducción al español de AliExpress. `min_rating` admite 1, 4 o 5. `photos_only` parte desactivado y `translate` parte activado.

Puede haber una importación en curso por producto. Cada ejecución consulta hasta 10 páginas e incorpora hasta 100 reseñas nuevas con un máximo de 3 fotos por reseña. Conserva el texto original y la traducción cuando están disponibles. Las fotos se guardan en el bucket privado `product-references`. Volver a importar conserva las ediciones y omite las reseñas que ya existen.

Cuando termine, `get_product` devuelve las reseñas en `pdp.reviews` como borradores, con sus fotos en `pdp.media` y el enlace de origen en `pdp.evidence`. El mismo resultado se puede revisar desde el catálogo. La importación requiere la migración `20261207154000_aliexpress_review_imports.sql` y usa la configuración existente de Supabase.

## Prueba local

Con DropFlex y Supabase locales activos y OAuth habilitado, define `DROPFLEX_TEST_MCP_URL=http://127.0.0.1:3000/api/mcp` y carga las mismas variables de Supabase del paso 2. Ejecuta `node --test lib/products/mcp.local.test.mjs`. La prueba crea y elimina sus propios usuarios y clientes de OAuth. Comprueba discovery, consentimiento, PKCE, renovación, revocación, separación de las sesiones de usuario, permisos de lectura y escritura y el reemplazo atómico del documento.
