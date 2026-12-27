import { expect, it } from "vitest";
import { weekProblem, withBreak } from "./shared";

it("a break goes in the middle of the day, at noon when that fits", () => {
  expect(withBreak([["09:00", "17:00"]])).toEqual([["09:00", "12:00"], ["13:00", "17:00"]]);
  expect(withBreak([["14:00", "20:00"]])).toEqual([["14:00", "16:30"], ["17:30", "20:00"]]);
  expect(withBreak([["09:00", "10:00"], ["12:00", "18:00"]])).toEqual([["09:00", "10:00"], ["12:00", "14:30"], ["15:30", "18:00"]]);
});
it("no break in hours that are too short or not filled in", () => { expect(withBreak([["09:00", "11:00"]])).toBeNull(); expect(withBreak([["", ""]])).toBeNull(); });
it("a break never makes the hours wrong", () => {
  for (const day of [["00:00", "23:59"], ["08:30", "14:15"], ["22:00", "23:00"], ["11:15", "14:15"]] as Array<[string, string]>) { const r = withBreak([day]); if (r) expect(weekProblem({ 1: r })).toBeNull(); }
});
