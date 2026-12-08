# ShrineEnry PRO en DropFlex

El preparador parte del ZIP de ShrineEnry PRO entregado por el mentor. Agrega el template alternativo `product.dropflex` y conecta sus Liquid con los metafields de producto de Shopify. El template original sigue disponible en el ZIP y el mismo alternativo sirve para todos los productos.

## Preparar el tema y los datos

```bash
npm run shopify:prepare
npm run shopify:prepare -- --sample
npm run shopify:prepare -- --document /ruta/ficha.json --file-refs /ruta/archivos.json
```

La salida por defecto es `.shopify-build/`. Usa `--theme /ruta/ShrineEnry-PRO.zip` para seleccionar otra ubicación del original. `--sample` usa la fila ficticia de `docs/product.json`.

Para leer Supabase, configura `NEXT_PUBLIC_SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` en `.env.local` o en el entorno del comando. El preparador consulta el producto del propietario indicado y lee la ficha con `get_product_document`.

```bash
npm run shopify:prepare -- --product-id <uuid-producto> --owner-id <uuid-propietario> --file-refs /ruta/archivos.json
```

`--file-refs` recibe un objeto de ID de medio de DropFlex a GID de Shopify Files. Un medio cuyo origen ya incluye un GID compatible puede resolverse sin ese archivo. El plan enumera los medios por subir en `pending_media` y las configuraciones pendientes en `issues`.

## En Shopify

- `ShrineEnry-DropFlex.zip` contiene el tema instalable. `metafield-definitions.json` define los tres campos de producto. `product.plan.json` contiene sus valores y el listado de campos de archivos obsoletos que debe retirar el publicador.
- El campo `dropflex.shrine_pdp` lleva los bloques activos, su orden y los valores que leen los Liquid. `dropflex.shrine_files` resuelve los medios de secciones e íconos. `dropflex.shrine_gallery` alimenta la galería nativa del tema en el orden seleccionado.
- El publicador puede usar `metafields` como entrada al agregar el `ownerId` del producto Shopify. Revisa `ready`, `issues` y `pending_media` antes de escribir. Usa la vista previa del tema con `?view=dropflex` para comprobar la ficha.
- La guía de tallas, los CTA, las políticas y la información de compra reutilizan los bloques de ShrineEnry. El precio y las variantes que cobra Shopify salen de su producto nativo. Los packs con regalos, descuento efectivo o proveedor externo requieren configurar ese motor de cobro. Los bloques de apps instaladas y las recomendaciones curadas se reportan como pendientes en el plan.

El preparador genera archivos y realiza lecturas de Supabase cuando se selecciona esa fuente.

## Enviar el template desde DropFlex

En el catálogo y las fichas de producto, DropFlex comprueba los temas de la tienda al abrir la app, al volver a ella y cada minuto mientras está visible. Busca ShrineEnry PRO en el tema activo y en la biblioteca. Si falta, el aviso lleva a **Temas** en Shopify, donde se puede importar el ZIP original de ShrineEnry o el ZIP preparado por DropFlex como tema sin publicar.

Cuando encuentra un tema compatible, DropFlex genera `product.dropflex` con el código de la versión desplegada y compara los archivos con Shopify. Da prioridad al tema activo compatible y luego a un borrador que ya incluya el template. El aviso muestra el destino antes del envío.

**Enviar template a Shopify** actualiza los archivos gestionados por DropFlex y agrega al layout existente los bloques que usa el template. La carga de medios y la asignación de `product.dropflex` a cada producto se hacen por separado. Para habilitar el envío, registra los permisos de temas en la app de Shopify y obtén la exención de Shopify para modificar archivos del tema. [Mutación `themeFilesUpsert`](https://shopify.dev/docs/api/admin-graphql/latest/mutations/themeFilesUpsert)
