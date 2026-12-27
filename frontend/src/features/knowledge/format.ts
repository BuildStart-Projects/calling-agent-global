export function formatPrice(minor: number | null, currency: string | null, from = false) {
  if (minor == null) return null;
  try {
    return `${from ? "from " : ""}${new Intl.NumberFormat(undefined, { style: "currency", currency: currency ?? "USD", maximumFractionDigits: minor % 100 ? 2 : 0 }).format(minor / 100)}`;
  } catch {
    return `${from ? "from " : ""}${(minor / 100).toFixed(2)} ${currency ?? ""}`;
  }
}
