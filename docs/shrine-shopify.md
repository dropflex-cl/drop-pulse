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

### Encabezado, pie y compra de la landing

La ficha `product.dropflex` muestra el logo de la tienda sin enlace y un pie con políticas y una página de contacto si está configurada. La compra usa el botón de EasySell cuando la app lo monta. La barra fija abre ese mismo formulario y aparece cuando el botón principal sale de la vista. Si EasySell no carga, la ficha conserva la compra nativa de Shopify para productos y ofertas por cantidad. El kit de productos distintos solo usa EasySell.

EasySell debe estar instalado y habilitado para el producto. El ZIP activa su app embed y una actualización del tema lo habilita conservando los demás ajustes. Para ofrecer packs desde la ficha, configura una oferta por cantidad en el formulario emergente de EasySell, con una opción por cantidad y sin preselección. Si la ficha ya incluye un plan de packs, solo muestra ofertas cuyo importe coincide con el plan. El importe elegido se refleja en el precio de la ficha y en la barra fija. [Configuración de EasySell](https://help.tyslo.com/en/article/how-to-create-quantity-offers-1ujsxzm/)

El preparador genera archivos y realiza lecturas de Supabase cuando se selecciona esa fuente.

## Enviar el template desde DropFlex

En el catálogo y las fichas de producto, DropFlex comprueba los temas de la tienda al abrir la app, al volver a ella y cada minuto mientras está visible. Busca ShrineEnry PRO en el tema activo y en la biblioteca.

Si falta ShrineEnry, pulsa **Instalar y publicar**. DropFlex toma el ZIP de su despliegue, lo carga a un destino temporal de Shopify y espera a que Shopify termine de procesar el tema. Luego verifica `product.dropflex` y activa el tema para los compradores. El aviso muestra la versión y qué tema quedará activo antes de iniciar el envío.

Si ShrineEnry ya está en la biblioteca, el aviso ofrece publicar ese tema y aplica la versión actual del template en el mismo paso cuando hay cambios. Si el tema activo cambia durante la instalación, el aviso pide comprobar nuevamente el destino.

**Enviar template a Shopify** actualiza los archivos gestionados por DropFlex cuando ShrineEnry ya es el tema activo. La carga de medios y la asignación de `product.dropflex` a cada producto se hacen por separado. La app necesita permisos de temas y la exención de Shopify para crear, actualizar y publicar. [Crear tema](https://shopify.dev/docs/api/admin-graphql/2026-07/mutations/themeCreate) · [Publicar tema](https://shopify.dev/docs/api/admin-graphql/2026-07/mutations/themePublish)

## Publicar una ficha de producto

Abre un producto vinculado a Shopify y entra en **Publicar en Shopify**. La tienda debe tener el tema actualizado y activo, y el producto debe estar activo en el canal Tienda online. Si DropFlex solicita permisos nuevos, vuelve a autorizar la conexión desde esa pantalla.

Para una sola variante, confirma el precio final. Para varias variantes, DropFlex conserva los precios configurados en Shopify. **Disponibilidad gestionada por el proveedor** desactiva el seguimiento de inventario y permite vender con cantidad cero. Verifica el stock con el proveedor antes de usar esa opción.

DropFlex sube las imágenes a Shopify Files, espera el estado `READY` y verifica las referencias de la ficha tras el envío. Un reintento reutiliza los archivos preparados. La galería de la landing usa el orden de DropFlex y el producto conserva su enlace, sus variantes y su galería de catálogo. El resultado enlaza la ficha publicada.

Para un kit con referencias distintas, selecciona **Kit de productos distintos con EasySell**. Configura en EasySell todos los componentes, el precio final y una sola oferta de compra para el kit. Confirma que el despacho reconoce los componentes. La ficha oculta el carrito nativo y usa el formulario de EasySell. [Configurar bundles en EasySell](https://help.tyslo.com/en/article/creating-and-customizing-product-bundles-in-easysell-10v9r0v/)

## ZIP del despliegue

La fuente de producción es `shrine/ShrineEnry-PRO.zip` en el bucket privado `theme-artifacts` de Supabase. La migración crea el bucket. El acceso del build usa `NEXT_PUBLIC_SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY`.

`npm run build` recompone el tema con los Liquid, las secciones y los templates del código que se está desplegando. El ZIP resultante va incluido en la función de instalación. Cada despliegue publica su propia versión del ZIP, identificada por su huella SHA-256. Un cambio del tema base requiere reemplazar el objeto privado y desplegar de nuevo. En desarrollo, el build usa el ZIP original del workspace si está disponible.
