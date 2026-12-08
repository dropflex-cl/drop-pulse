# Onboarding de DropFlex

`/onboarding` retoma la configuración después del inicio de sesión. El primer paso, `/onboarding/shopify`, vincula una tienda de Shopify. El segundo, `/onboarding/meta`, autoriza Meta Ads y guarda una cuenta publicitaria activa, una página y un píxel disponible para esa cuenta. Al terminar, el usuario llega al índice de productos en `/protected`.

El índice recorre el catálogo completo al abrirse o al pulsar **Actualizar**. Registra los productos nuevos y confirma en Shopify cada producto ausente antes de borrar sus archivos de Storage y su ficha de DropFlex. Para asociar archivos al producto, guárdalos en Storage bajo `<user_id>/<product_id>/`.

## Configuración local y despliegue

1. Configura las variables de [`.env.example`](../.env.example) y aplica las migraciones de Supabase al ambiente correspondiente. Para la instancia local usa `supabase migration up`. Si confirmas cuentas por correo, dirige la plantilla de Supabase a `/auth/confirm` con `token_hash` y `type`. El destino predeterminado es `/onboarding`.
2. En Shopify, vincula una app no embebida de instalación administrada con [`shopify.app.toml`](../shopify.app.toml). Configura el Client ID y reemplaza el dominio de ejemplo por el origen HTTPS de `APP_URL`. La entrada desde Shopify es `/api/onboarding/shopify/install` y el callback es `/api/onboarding/shopify/callback`. Actualiza la configuración de la app con Shopify CLI. DropFlex solicita `read_products` para el catálogo, `read_themes` y `write_themes` para el template y `write_products`, `write_files` y `write_inventory` para publicar fichas. Si la tienda se conectó antes, el aviso de la zona de productos y la pantalla **Publicar en Shopify** permiten actualizar los permisos. [Autenticación de apps independientes](https://shopify.dev/docs/apps/build/authentication-authorization/authenticate-standalone-apps)
3. En Meta, registra `<APP_URL>/api/onboarding/meta/callback` como redirección OAuth. Configura `<APP_URL>/api/webhooks/meta/deauthorize` y `<APP_URL>/api/webhooks/meta/data-deletion`. En Facebook Login for Business usa una configuración de **token de usuario** con `ads_read`, `ads_management`, `business_management` y `pages_show_list` e indica el ID en `META_LOGIN_CONFIG_ID`. Con la variable vacía, se solicitan esos permisos en el inicio de sesión clásico. [Configuración de Facebook Login for Business](https://developers.facebook.com/docs/fundraiser-api/create-an-app/)
4. Ejecuta `npm run dev` y abre `/onboarding`.

## Datos de conexión

- `shopify_connections` conserva dominio canónico, ID, nombre, moneda, permisos y vencimientos. La conexión usa el token offline con vencimiento y la renovación rotativa de Shopify. [Tokens de acceso](https://shopify.dev/docs/apps/build/authentication-authorization/access-tokens)
- `meta_connections` conserva la identidad, los vencimientos, los permisos y los activos elegidos. El estado `action` indica que el inicio de sesión con Meta se completó y queda pendiente elegir los activos. `connected` indica que los tres activos se validaron en Meta y se guardaron. [Depuración de tokens](https://developers.facebook.com/docs/graph-api/reference/debug_token)
- Supabase protege las lecturas por usuario con RLS. Las credenciales de ambos proveedores se guardan en Vault desde el servidor. Los callbacks validan la sesión, la firma del estado y la cookie del navegador. Los eventos firmados invalidan o eliminan las conexiones según lo que comunique cada proveedor.
