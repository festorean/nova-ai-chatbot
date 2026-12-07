/**
 * Prices exactly as the site prints them: in the listing's own currency,
 * never converted. Safe on the client and the server.
 */
export function formatPrice(price: number, currency: string): string {
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(price);
}
