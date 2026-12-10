/** A kirim price (USD per unit, "1 450,5" allowed): a number > 0 that fits Decimal(14,2), else null. Shared by the form and the server. */
export function parsePrice(raw: unknown) {
  const price = Math.round(Number(String(raw ?? "").replace(/\s/g, "").replace(",", ".")) * 100) / 100;
  return price > 0 && price < 1e10 ? price : null;
}
