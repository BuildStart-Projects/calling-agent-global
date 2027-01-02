// The search above the list of products and services.
type Item = { name: string; description?: string | null; price_minor?: number | null };

const plain = (s: string) => s.normalize("NFKC").toLowerCase();
/** "PM-3545" and "pm 3545" are the same. Vowel signs (Sinhala, Tamil) are part of the word. */
const tight = (s: string) => plain(s).replace(/[^\p{L}\p{M}\p{N}]+/gu, "");

/** Every word must be in the name, the description or the price. The closest names come first. */
export function searchItems<T extends Item>(items: T[], query: string): T[] {
  const words = plain(query).split(/\s+/).filter((w) => tight(w)), whole = tight(query);
  if (!query.trim()) return items;
  if (!whole) return [];
  const closest: T[] = [], byName: T[] = [], others: T[] = [];
  for (const i of items) {
    const name = plain(i.name), close = tight(i.name), about = plain(i.description ?? ""), price = i.price_minor == null ? "" : String(i.price_minor / 100);
    const inName = (w: string) => name.includes(w) || close.includes(tight(w));
    // "22,500,000" and "22500000". Short numbers are in too many prices to help.
    const inPrice = (w: string) => /^\d[\d,]{2,}(\.\d+)?$/.test(w) && price.startsWith(w.replace(/,/g, ""));
    if (close.includes(whole)) closest.push(i);
    else if (words.every(inName)) byName.push(i);
    else if (words.every((w) => inName(w) || about.includes(w) || inPrice(w))) others.push(i);
  }
  return [...closest, ...byName, ...others];
}
