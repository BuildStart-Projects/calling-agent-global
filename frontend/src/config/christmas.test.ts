import { describe, expect, it } from "vitest";
import { isChristmas, planOffer } from "./christmas";

describe("Christmas offer", () => {
  const dec = new Date(2026, 11, 15, 12, 0, 0);
  const jan = new Date(2027, 0, 1, 0, 0, 1);

  it("runs 1–31 December only", () => {
    expect(isChristmas(new Date(2026, 10, 30, 23, 59))).toBe(false);
    expect(isChristmas(dec)).toBe(true);
    expect(isChristmas(new Date(2026, 11, 31, 23, 59, 0))).toBe(true);
    expect(isChristmas(jan)).toBe(false);
  });

  it("computes the saving from the real price", () => {
    expect(planOffer("pro", 1900, dec)).toEqual({ regular: 2500, price: 1900, percent: 24, yearly: 7200 });
    expect(planOffer("enterprise", 4900, dec)).toEqual({ regular: 6000, price: 4900, percent: 18, yearly: 13200 });
  });

  it("shows no saving when there isn't one", () => {
    expect(planOffer("free", 0, dec)).toBeNull();
    expect(planOffer("pro", 2500, dec)).toBeNull(); // price already raised
    expect(planOffer("pro", 1900, jan)).toBeNull(); // offer over
    expect(planOffer("unknown", 1900, dec)).toBeNull();
  });
});
