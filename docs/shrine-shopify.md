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

### Modo Navidad

Después de enviar el template desde DropFlex, abre **Tienda online → Temas → Personalizar → Configuración del tema → DropFlex** en Shopify. Marca **Modo Navidad**, revisa una ficha con la plantilla `dropflex` y guarda. El ajuste viene desactivado. Se aplica a todas las fichas `product.dropflex` del tema y se conserva al actualizarlo. Puedes desmarcarlo sin volver a publicar productos.

Los lazos y esferas enmarcan la marca. El pie lleva una cinta y los separadores y cintas de ofertas usan el ícono de regalo cuando la ficha no tiene uno propio. El copo de la esfera derecha permite ocultar o volver a mostrar la nieve durante la visita a esa página. Si el dispositivo solicita movimiento reducido, la ficha muestra solo los adornos estáticos de Navidad.

### Auditoría de la ficha de Datazo frente a PetsPup

La comparación se hizo con las páginas de producto públicas a 390 px y 1280 px de ancho. Datazo mostraba tres bloques después de la galería y la compra. El borrador de DropFlex contenía bloques adicionales. El template usa el orden y estado de activación del documento publicado en Shopify. Una actualización de archivos del tema y una publicación de la ficha son operaciones separadas. [PetsPup](https://petspup.net/products/masticables-antipicazon-para-perros-alergias-e-inmunidad) · [Datazo](https://datazo.cl/products/alfombra-secado-rapido-para-bano?pb=0)

| Bloque | Qué se observó | Criterio en DropFlex |
| --- | --- | --- |
| Barra y navegación | PetsPup combina campaña y navegación. Datazo mostraba su marca. | Barra compacta y legible si existe un anuncio publicado. El encabezado de la ficha mantiene la marca y fija la barra de campaña. El contador admite un vencimiento común o una duración configurada desde la primera visita. |
| Galería y título | Ambas fichas usan galería con miniaturas. El kit tiene un título largo. | Usa el orden y los textos alternativos de la ficha. Ajusta el tamaño del título al ancho disponible. |
| Valoración y beneficios | PetsPup muestra valoración y beneficios junto al título. | Los beneficios pertenecen a la primera pantalla. La valoración requiere su fuente y sus datos. |
| Precio, packs y compra | PetsPup muestra varias ofertas. Datazo mostraba el precio de un kit y el estado «Agotado». | Conserva el precio nativo, el botón amplio y las opciones que reconoce el motor de compra. El kit usa EasySell con sus componentes configurados. |
| Videos | PetsPup sitúa videos inmediatamente después de la compra. La ficha pública de Datazo carecía del bloque. | Muestra tarjetas si hay videos referenciados. Los controles configurados son visibles y las estrellas requieren una nota. |
| Separadores | PetsPup utiliza transiciones antes de la tabla y del recorrido. | Conserva las capas, medidas y animaciones de ShrineEnry. Cada ficha puede ajustar el separador. |
| Comparativa | PetsPup compara características con una alternativa. El bloque estaba guardado en el borrador del kit. | Conserva la columna principal y las alternativas de la ficha. Los nombres largos admiten saltos de línea en móvil. |
| Descripción y «Así funciona» | Datazo mostraba la descripción y cuatro escenas. PetsPup conecta cuatro tarjetas a lo largo de la página. | Limita el ancho del texto y usa una superficie suave para diferenciar el recorrido. Cada tarjeta mantiene su imagen y rótulo. |
| FAQ | PetsPup usa escena central y acordeón. Datazo mostraba preguntas en una composición de dos columnas sin escena. | Con imagen principal se mantiene la escena interactiva. El acordeón se centra y ocupa una columna cuando falta la imagen. |
| Comunidad | PetsPup usa fotos en movimiento. En Datazo, las fotos del kit estaban en el borrador. | Conserva la galería animada de ShrineEnry y las leyendas de las fotos. La navegación manual sigue disponible en la configuración del bloque. |
| Cinta informativa | La referencia también muestra una cinta en el encabezado. | Conserva las dos cintas animadas de ShrineEnry. La lista estática apilada sigue disponible al desactivar la cinta posterior y dejar el contador apagado. |
| Despacho | La referencia enlaza a sus políticas. Datazo deriva la consulta a su formulario. | El resumen aparece junto a la compra y el acordeón respeta el ancho de lectura. El cronograma requiere etapas y plazos. |
| Garantía y cambios | PetsPup destaca una garantía de 45 días. Datazo tiene un canal de consulta. | Una garantía con plazo puede mostrar la cifra. El bloque informativo presenta su título y enlace sin dejar un espacio reservado para la cifra. |
| Reseñas | La referencia muestra tarjetas. La ficha del kit aún carece de reseñas verificadas. | Las reseñas publicadas usan tarjetas. Si hay un mensaje de estado vacío, ocupa un espacio breve. |
| Pie | La referencia reúne enlaces, marca y suscripción. Datazo mostraba una fila breve. | Agrupa marca y enlaces en columnas que se apilan en móvil. Usa los enlaces configurados o las políticas y el contacto de Shopify. |

El preparador genera archivos y realiza lecturas de Supabase cuando se selecciona esa fuente.

### Color de acento por producto

En **Producto → Apariencia**, elige una combinación, revisa la vista previa y pulsa **Guardar apariencia**. DropFlex guarda ambos tonos en `pdp.appearance.color_tokens`, con `brand` para el acento y `secondary` para el secundario. El MCP usa esos mismos campos y admite hex de tres o seis dígitos con o sin `#`. Si los tonos guardados difieren de la paleta sugerida, aparecen como **Combinación actual**. Puedes conservar ese par o aplicar el sugerido para el mismo acento.

Las fichas que solo tienen acento usan su secundario de la paleta, o un tono de contraste calculado si el acento es personalizado. Puedes guardar la combinación desde **Apariencia**. Sin un acento válido, la ficha usa verde salvia `#355c50` con durazno suave `#f1c7af` como par predeterminado.

La [paleta del selector](../lib/products/accent.mjs) usa tonos saturados para dar al botón de compra un punto de destaque. Las sugerencias parten de asociaciones observadas en estudios de marca, como el rojo con la energía y el azul con la competencia. Los usos por categoría son hipótesis de diseño. Su efecto sobre la intención de compra depende del producto, las fotos y la audiencia. La paleta asegura al menos 4,5:1 entre el texto y el botón y 3:1 entre el botón y las superficies claras derivadas. [Labrecque y Milne](https://link.springer.com/article/10.1007/s11747-010-0245-y) · [Elliot y Maier](https://www.annualreviews.org/content/journals/10.1146/annurev-psych-010213-115035) · [WCAG 2.2](https://www.w3.org/WAI/WCAG22/quickref/)

Los colores de `presentation` de cada sección tienen prioridad. La paleta solo completa campos de color y conserva las variantes de diseño, tamaños y animaciones de ShrineEnry y de la ficha. Los tonos calculados se envían en el documento del producto, así que un cambio de color se ve en la tienda al volver a publicar la ficha.

El botón de compra usa un fondo sólido de acento. Los fondos de las secciones grandes usan transiciones suaves entre dos tonos del acento. Los separadores muestran capas sólidas de un mismo color. El primer separador usa tonos del acento y el segundo, tonos del secundario. Los separadores siguientes vuelven al acento. Cuando hay cintas cruzadas, la delantera usa el secundario y la posterior usa un tono de contraste del acento. Una cinta individual usa el acento. Cada cinta elige texto negro o blanco según su fondo.

**Ícono decorativo** comparte una figura entre las olas, las cintas, la barra de campaña, Comunidad y los avatares sin foto del FAQ. DropFlex guarda la elección en `pdp.appearance.decorative_icon`. **Del tema** restaura las decoraciones de cada bloque. Las fotos del FAQ y el ícono explícito de la barra de campaña tienen prioridad.

Las fichas de Datazo muestran por defecto el logo vectorial de Drop Pulse. El logo conserva su contorno y deriva del acento los tonos del domo, las esferas y la etiqueta. Si la ficha tiene un logo propio configurado en el encabezado, Shopify usa esa imagen. Las fichas publicadas antes de guardar el acento en la ficha pueden leer el metafield anterior `dropflex.accent`.

## Enviar el template desde DropFlex

En el catálogo y las fichas de producto, DropFlex comprueba los temas de la tienda al abrir la app, al volver a ella y cada minuto mientras está visible. Busca ShrineEnry PRO en el tema activo y en la biblioteca.

Si falta ShrineEnry, pulsa **Instalar y publicar**. DropFlex toma el ZIP de su despliegue, lo carga a un destino temporal de Shopify y espera a que Shopify termine de procesar el tema. Luego verifica `product.dropflex` y activa el tema para los compradores. El aviso muestra la versión y qué tema quedará activo antes de iniciar el envío.

Si ShrineEnry ya está en la biblioteca, el aviso ofrece publicar ese tema y aplica la versión actual del template en el mismo paso cuando hay cambios. Si el tema activo cambia durante la instalación, el aviso pide comprobar nuevamente el destino.

**Enviar template a Shopify** actualiza los archivos gestionados por DropFlex cuando ShrineEnry ya es el tema activo. La carga de medios y la asignación de `product.dropflex` a cada producto se hacen por separado. La app necesita permisos de temas y la exención de Shopify para crear, actualizar y publicar. [Crear tema](https://shopify.dev/docs/api/admin-graphql/2026-07/mutations/themeCreate) · [Publicar tema](https://shopify.dev/docs/api/admin-graphql/2026-07/mutations/themePublish)

## Publicar una ficha de producto

Abre un producto vinculado a Shopify y entra en **Publicar en Shopify**. La tienda debe tener el tema actualizado y activo, y el producto debe estar activo en el canal Tienda online. Si DropFlex solicita permisos nuevos, vuelve a autorizar la conexión desde esa pantalla.

La pantalla muestra el precio y los packs guardados. Pulsa **Publicar en Shopify** para enviar la ficha. DropFlex vuelve a leer los datos en el servidor y verifica las revisiones de la ficha y del producto de Shopify antes de escribir. Para modificar el precio, usa **Precio y packs**.

La venta se registra como una variante por la cantidad pedida. Shopify conserva el ID de la unidad y su SKU. Cuando la única opción es el antiguo **Pack** de Drop Pulse, la publicación conserva **1 unidad** y retira las variantes de cantidades superiores. Las opciones propias, como color o talla, bloquean el envío. El proveedor gestiona el stock. Shopify deja de seguir el inventario y permite vender con cantidad cero.

Para packs por cantidad sin proveedor explícito, DropFlex usa EasySell. La ficha conserva los packs elegidos y sus textos. Cuando faltan, se usa el plan de precios guardado. **Configurar packs en EasySell** muestra los descuentos fijos que debes tener en la oferta de EasySell. La publicación no configura la app externa. Los kits ya publicados con EasySell conservan su modalidad y el precio de Shopify.

El botón principal de compra que apunta a una sección activa de packs se adapta al botón de compra de Shopify con EasySell. Los enlaces desde otras secciones siguen apuntando a los packs.

DropFlex sube las imágenes a Shopify Files, espera el estado `READY` y verifica las referencias de la ficha tras el envío. Un reintento reutiliza los archivos preparados. La galería de la landing usa el orden de DropFlex y el producto conserva su enlace y su galería de catálogo. El resultado enlaza la ficha publicada.

## ZIP del despliegue

La fuente de producción es `shrine/ShrineEnry-PRO.zip` en el bucket privado `theme-artifacts` de Supabase. La migración crea el bucket. El acceso del build usa `NEXT_PUBLIC_SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY`.

`npm run build` recompone el tema con los Liquid, las secciones y los templates del código que se está desplegando. El ZIP resultante va incluido en la función de instalación. Cada despliegue publica su propia versión del ZIP, identificada por su huella SHA-256. Un cambio del tema base requiere reemplazar el objeto privado y desplegar de nuevo. En desarrollo, el build usa el ZIP original del workspace si está disponible.
