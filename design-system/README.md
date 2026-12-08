# Design system de DropFlex

Usa los tokens semánticos de [app/globals.css](../app/globals.css) y los componentes de [components/ui](../components/ui). El tema claro y oscuro comparte las mismas clases semánticas. Los formularios del proyecto combinan `Label`, `Input`, `Button` y `Card`.

| Componente | Cuándo usarlo | Ejemplo |
| --- | --- | --- |
| [OnboardingStep](../components/onboarding/step.tsx) | Marco compartido por los dos pasos de conexión, con navegación, título y contenido. | `<OnboardingStep step={1} title="Conecta tu tienda" description="Vincula tu tienda.">…</OnboardingStep>` |
| [Select](../components/ui/select.tsx) | Control nativo de selección cuando se elige un valor de una lista. Usa un `Label` asociado por `id`. | `<Select id="account" name="account" required><option value="1">Mi cuenta</option></Select>` |
| [FormAlert](../components/ui/form-alert.tsx) | Mensaje de error de un formulario o de una conexión, anunciado a lectores de pantalla. | `<FormAlert>{state?.error}</FormAlert>` |
| [SubmitButton](../components/ui/submit-button.tsx) | Envío de un formulario con una acción de React. Muestra el texto de espera y bloquea envíos duplicados mientras la acción se ejecuta. | `<SubmitButton pendingLabel="Guardando…">Guardar</SubmitButton>` |
| [ProductIndex](../components/products/product-index.tsx) | Catálogo de Shopify en filas compactas con miniatura, nombre y separadores dentro de `Card`. | `<ProductIndex shopName="Mi tienda" />` |
| [ProductSidebar](../components/products/product-sidebar.tsx) | Navegación del layout de un producto. Muestra su nombre, el acceso al catálogo y la sección activa. Va a la izquierda en escritorio y sobre el contenido en pantallas estrechas. | `<ProductSidebar id={id} title={product.title} dropiUrl={product.dropiUrl} />` |
| [DropiProductLink](../components/products/dropi-product-link.tsx) | Acceso al producto del catálogo de Dropi Chile en una nueva pestaña. Se usa en el índice y en la barra lateral del producto. | `<DropiProductLink url={product.dropiUrl} title={product.title} />` |
| [ProductPricingForm](../components/products/product-pricing-form.tsx) | Editor de precios contra entrega. Pide el costo del proveedor, despliega los supuestos y compara el margen al mover el descuento de los packs. | `<ProductPricingForm productId={id} currency="CLP" updatedAt={revision} savedPlan={plan} />` |
| [ProductPublicationForm](../components/products/product-publication-form.tsx) | Configura precio, disponibilidad y tipo de oferta antes de publicar una ficha en Shopify. | <code>&lt;ProductPublicationForm {...publication} /&gt;</code> |
| [PricingBreakdown](../components/products/pricing-breakdown.tsx) | Desglose de producto, envío, anuncios y ganancia para el pack seleccionado. Usa los resultados de la calculadora de precios. | `<PricingBreakdown plan={plan} pack={pack} money={formatMoney} percent={formatPercent} />` |
| [ReviewImporter](../components/products/review-importer.tsx) | Formulario de importación de reseñas desde AliExpress con filtros, avance y resultado. | `<ReviewImporter productId={id} initialJob={job} />` |
| [TemplateUpdateNotice](../components/shopify/template-update-notice.tsx) | Aviso persistente al pie de la zona de productos. Permite autorizar Shopify, instalar y publicar la versión de ShrineEnry del servidor, o actualizar el template activo. | `<TemplateUpdateNotice />` al final del layout de productos |
| [Encabezado y pie de landing](../lib/shopify/shrine/liquid/landing-header.liquid) | Encabezado con marca y pie con políticas y contacto en `product.dropflex`. | `{% render 'df-shrine-landing-header', logo: df_logo %}` y `{% render 'df-shrine-landing-footer' %}` |
| [Compra y packs de landing](../lib/shopify/shrine/liquid/purchase.liquid) | Selector de packs y precio coordinados con la compra principal y la barra fija. | `{% render 'df-shrine-purchase', product: product, document: df_document, form_id: product_form_id, section_id: section.id %}` |
| [Secciones de la landing Shopify](../lib/shopify/shrine/assets/df-shrine-landing.css) | El adaptador usa un ancho común para descripción, acordeones de despacho y estados vacíos. La cinta informativa pasa a varias líneas en móvil. | Usa `df-shrine-prose page-width` para texto largo. Deriva tintas, superficies y botones con [`landingPalette`](../lib/shopify/shrine/palette.mjs) y asigna sus tonos semánticos en [`payload.mjs`](../lib/shopify/shrine/payload.mjs). |

Los formularios compuestos de conexión viven en [`ShopifyForm`](../components/onboarding/shopify-form.tsx) y [`MetaAuthorizeForm` y `MetaAssetsForm`](../components/onboarding/meta-form.tsx). Úsalos en las vistas que inician OAuth o necesitan que el usuario elija activos de Meta.

[`ConnectionHeader`](../components/connection-header.tsx) muestra el acceso al flujo de conexiones y la acción de cierre de sesión. `ConnectionLoading` anuncia la carga en las vistas que consultan el estado de las conexiones.
