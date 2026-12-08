const DROPI_PRODUCT_BASE = "https://app.dropi.cl/dashboard/product-details/";
const productId = /^[1-9][0-9]*$/;
const productUrl = /^https:\/\/app\.dropi\.cl\/dashboard\/product-details\/[1-9][0-9]*\/[a-z0-9-]+$/;

function readDropifyProductId(value: string): string {
  if (!value.startsWith("{")) return value;

  try {
    const { id } = JSON.parse(value) as { id?: unknown };
    if (typeof id === "string") return id.trim();
    if (typeof id === "number" && Number.isSafeInteger(id)) return String(id);
  } catch {
    // An incomplete metafield should never replace a previously saved link.
  }
  return "";
}

export function dropiProductUrl(value: string | null | undefined): string | null {
  const link = value?.trim();
  if (!link) return null;
  if (isDropiProductUrl(link)) return link;
  const id = readDropifyProductId(link);
  // Dropi Chile's detail route requires a name segment and loads the product by ID.
  return productId.test(id) ? `${DROPI_PRODUCT_BASE}${id}/producto` : null;
}

export function isDropiProductUrl(url: string | null): url is string {
  return typeof url === "string" && productUrl.test(url);
}
