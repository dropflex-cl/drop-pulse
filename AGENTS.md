# DropFlex

## Componentes y design system

- Antes de implementar o modificar una interfaz, revisa [el design system](design-system/README.md), los componentes existentes en `components/ui/` y los tokens en `app/globals.css`. Reutiliza o extiende los componentes que ya resuelven el patrón.
- Si necesitas un componente nuevo, deja una referencia con su propósito, ubicación y un ejemplo de uso en `design-system/README.md`. Reutilízalo cuando aparezca el mismo patrón.

## Git

- Haz los nuevos commits de DropFlex en `main` y súbelos directamente a `origin/main`.

## Precio y packs

- Antes de calcular el precio o los packs de un producto, pregunta cuánto paga el comerciante al proveedor por unidad. Usa el importe que indique como base del cálculo, aunque el catálogo ya tenga un costo registrado.

## Validación obligatoria del template de Shopify

- Después de terminar cada funcionalidad o corrección del template, ejecuta `npm run check:shopify` y `npm run test:shopify`. Ambas deben pasar antes de cerrar el cambio, hacer commit o hacer push. Para las pruebas que requieren el ZIP de ShrineEnry, una ejecución que las omite queda pendiente.
- `check:shopify` prueba el ZIP completo generado con Shopify Theme Check y las reglas de importación de los archivos modificados. El build y la preparación del template deben fallar si la validación encuentra una regresión. Corrige los errores nuevos en las fuentes del template y vuelve a ejecutar ambos comandos.
