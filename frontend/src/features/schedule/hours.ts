// Which hours are needed for a list of people. The server plans the same way: hours fill up in order, up to their free places.
export type Hour = { start: string; free: number };

export const sorted = (hours: Hour[]) => [...hours].sort((a, b) => a.start.localeCompare(b.start));

/** How many calls each picked hour gets. */
export function spread(hours: Hour[], people: number): Array<Hour & { calls: number }> {
  let left = people;
  return sorted(hours).map((h) => { const calls = Math.min(left, h.free); left -= calls; return { ...h, calls }; });
}

/** People who still have no time, and how many more (empty) hours that takes. */
export function missing(hours: Hour[], people: number, perHour: number): { people: number; hours: number } {
  const left = Math.max(0, people - hours.reduce((n, h) => n + h.free, 0));
  return { people: left, hours: Math.ceil(left / perHour) };
}

/** The picked hours after the free places were loaded again. */
export function refreshed(picked: Hour[], now: Hour[]): Hour[] {
  const free = new Map(now.map((h) => [h.start, h.free]));
  return picked.map((h) => ({ ...h, free: free.get(h.start) ?? h.free })).filter((h) => h.free > 0);
}
