import { describe, expect, it } from "vitest";
import { searchItems } from "./searchItems";

const items = [
  { name: "Jetour T1 Comfort", price_minor: 2250000000, description: "Family SUV" }, { name: "Jetour T1 Luxury Plus", price_minor: 3650000000, description: null },
  { name: "JAC T9", price_minor: 1850000000 }, { name: "RT 4625 (35-ton, 24 ft)", price_minor: 1799500000 }, { name: "PM 3545 (45-ton)", price_minor: 1379500000, description: "Stronger than the JAC T9" },
  { name: "චොකලට් කේක්", price_minor: 450050 }, { name: "Free check", price_minor: null },
];
const found = (q: string) => searchItems(items, q).map((i) => i.name);

describe("searchItems", () => {
  it("shows everything, in the same order, without a search", () => { expect(searchItems(items, "")).toBe(items); expect(searchItems(items, "   ")).toBe(items); });
  it("finds names in any case, with the words in any order", () => {
    expect(found("jetour")).toEqual(["Jetour T1 Comfort", "Jetour T1 Luxury Plus"]);
    expect(found("plus T1")).toEqual(["Jetour T1 Luxury Plus"]);
  });
  it("does not mind spaces and dashes", () => { for (const q of ["pm3545", "PM-3545", "pm 3545", " pm  3545 "]) expect(found(q)).toEqual(["PM 3545 (45-ton)"]); expect(found("35 ton")[0]).toBe("RT 4625 (35-ton, 24 ft)"); }); // "35" and "ton" are in PM 3545 (45-ton) too
  it("finds a price, with or without commas", () => { expect(found("22,500,000")).toEqual(["Jetour T1 Comfort"]); expect(found("22500000")).toEqual(["Jetour T1 Comfort"]); expect(found("4500.5")).toEqual(["චොකලට් කේක්"]); });
  it("looks in the description too, names first", () => { expect(found("suv")).toEqual(["Jetour T1 Comfort"]); expect(found("jac t9")).toEqual(["JAC T9", "PM 3545 (45-ton)"]); });
  it("finds Sinhala names", () => { expect(found("කේක්")).toEqual(["චොකලට් කේක්"]); });
  it("finds nothing when nothing fits", () => { for (const q of ["boat", "jetour boat", "???"]) expect(found(q)).toEqual([]); });
});
