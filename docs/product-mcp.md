# MCP de productos de DropFlex

El servidor Streamable HTTP está en `/api/mcp`. Guarda el documento definido en [product.json](product.json) en las tablas de Supabase. Los archivos de medios se representan por sus referencias del documento.

## Conexión

Aplica las migraciones con `supabase migration up --local` y ejecuta DropFlex con `npm run dev`. Configura `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` para esa misma base. En despliegues, configura `APP_URL` con el origen de DropFlex. El endpoint requiere un token de acceso vigente de un usuario autenticado en ese proyecto de Supabase.

Ejemplo de configuración de Codex. Define `DROPFLEX_ACCESS_TOKEN` en el entorno del cliente con el `access_token` de la sesión del usuario. Renueva el valor cuando expire.

```toml
[mcp_servers.dropflex-products]
url = "http://localhost:3000/api/mcp"
bearer_token_env_var = "DROPFLEX_ACCESS_TOKEN"
```

## Operaciones

| Operación | Entrada | Resultado |
| --- | --- | --- |
| Recurso `dropflex://products/schema` | URI | JSON Schema del producto. |
| `get_product` | `product_id` en formato UUID | Documento reconstruido, con `updated_at`. La lectura está limitada a los productos del usuario. |
| `save_product` | `product` completo. Para un reemplazo, también `expected_updated_at` de la última lectura. | `product_id` y el nuevo `updated_at`. |

Para crear, envía un UUID nuevo y omite `expected_updated_at`. Si el producto ya existe, lee su documento antes de editar. Para un producto importado del catálogo con una PDP todavía vacía, conserva sus identificadores y completa las secciones requeridas antes de guardar. `save_product` reemplaza el documento completo, incluidas sus colecciones. Para conservar contenido existente, inclúyelo en el documento enviado.

El guardado valida el JSON, conserva el orden de las colecciones y usa una transacción bajo las políticas de propiedad de Supabase. Un conflicto o una referencia inválida revierte el cambio. El usuario y las marcas de tiempo del registro los administra Supabase. La lectura usa la representación canónica de las tablas: omite valores nulos y puede omitir colecciones opcionales vacías, devuelve las fechas en formato de Postgres y presenta los precios de la variante predeterminada cuando existe.

## Prueba local

Con DropFlex y Supabase locales activos, define `DROPFLEX_TEST_MCP_URL=http://127.0.0.1:3000/api/mcp`, las dos variables públicas de Supabase y `SUPABASE_SERVICE_ROLE_KEY` de la instancia local. Ejecuta `node --test lib/products/mcp.local.test.mjs`. La clave de servicio se usa para crear y retirar los usuarios de prueba. Las llamadas MCP usan exclusivamente los tokens de esos usuarios.
