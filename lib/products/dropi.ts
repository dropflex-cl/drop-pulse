const DROPI_PRODUCT_BASE = "https://app.dropi.cl/dashboard/product-details/";
const productId = /^[1-9][0-9]*$/;
const productUrl = /^https:\/\/app\.dropi\.cl\/dashboard\/product-details\/[1-9][0-9]*\/[a-z0-9-]+$/;

export function dropiProductUrl(value: string | null | undefined): string | null {
  const link = value?.trim();
  if (!link) return null;
  if (isDropiProductUrl(link)) return link;
  // Dropi Chile's detail route requires a name segment and loads the product by ID.
  return productId.test(link) ? `${DROPI_PRODUCT_BASE}${link}/producto` : null;
}

export function isDropiProductUrl(url: string | null): url is string {
  return typeof url === "string" && productUrl.test(url);
}
