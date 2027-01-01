import { describe, expect, it } from "vitest";
import { missing, refreshed, spread } from "./hours";

const h = (n: number, free = 20) => ({ start: `2027-01-05T${String(n).padStart(2, "0")}:30:00.000Z`, free });

describe("hours for scheduled calls", () => {
  it("asks for 3 hours for 45 people", () => {
    expect(missing([], 45, 20)).toEqual({ people: 45, hours: 3 });
    expect(missing([h(4), h(5)], 45, 20)).toEqual({ people: 5, hours: 1 });
    expect(missing([h(4), h(5), h(6)], 45, 20)).toEqual({ people: 0, hours: 0 });
    expect(missing([], 20, 20).hours).toBe(1);
    expect(missing([], 21, 20).hours).toBe(2);
  });
  it("counts only the free places of an hour", () => {
    expect(missing([h(4, 4), h(5), h(6)], 45, 20)).toEqual({ people: 1, hours: 1 });
  });
  it("fills the hours in order", () => {
    expect(spread([h(6), h(4), h(5, 15)], 40).map((x) => x.calls)).toEqual([20, 15, 5]);
    expect(spread([h(4), h(5)], 12).map((x) => x.calls)).toEqual([12, 0]);
  });
  it("drops an hour that filled up meanwhile", () => {
    expect(refreshed([h(4), h(5), h(9)], [h(4, 0), h(5, 7)])).toEqual([h(5, 7), h(9)]);
  });
});
