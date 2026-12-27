import { describe, expect, it } from "vitest";
import { isAcceptedDoc, linesOf } from "./extract";

describe("text of a PDF", () => {
  it("keeps a price in the line of its item", () => {
    const at = (str: string, x: number, y: number) => ({ str, transform: [1, 0, 0, 1, x, y], height: 10 });
    expect(linesOf([at("2,500", 300, 700.8), at("Haircut", 50, 700), at("Colour", 50, 680), at(" ", 90, 680), at("9,000", 300, 679)])).toBe("Haircut 2,500\nColour 9,000");
  });
  it("knows what it can read", () => {
    const f = (name: string, type = "") => isAcceptedDoc(new File(["x"], name, { type }));
    expect([f("a.PDF"), f("a.csv"), f("photo", "image/png"), f("a.heic"), f("a.zip"), f("a.xlsx")]).toEqual([true, true, true, true, false, false]);
  });
});
