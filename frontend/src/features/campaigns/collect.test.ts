import { describe, expect, it } from "vitest";
import { answerText, collectFields, newField } from "./collect";

describe("campaign answers", () => {
  it("reads old lists of words and new columns", () => {
    expect(collectFields(["Vehicle number", "", "Pickup date"])).toEqual([{ key: "f1", label: "Vehicle number", type: "text" }, { key: "f3", label: "Pickup date", type: "text" }]);
    const f = [{ key: "a", label: "Agreed", type: "yes_no" as const }];
    expect(collectFields(f)).toEqual(f);
    expect(collectFields([{ key: "a", label: "Agreed", type: "odd" }, { label: "no key" }, null])).toEqual([{ key: "a", label: "Agreed", type: "text" }]);
    expect(collectFields(undefined)).toEqual([]);
  });
  it("shows dates and yes/no the way people read them", () => {
    const now = new Date(2027, 0, 2);
    expect(answerText("date_time", "2027-01-05T10:00", now)).toBe("Tue 5 Jan, 10:00 AM");
    expect(answerText("date_time", "2027-01-05", now)).toBe("Tue 5 Jan");
    expect(answerText("date", "2028-01-05", now)).toBe("Wed 5 Jan 2028");
    expect(answerText("date_time", "next week, evening", now)).toBe("next week, evening");
    expect([answerText("yes_no", "yes"), answerText("yes_no", "no"), answerText("yes_no", "maybe"), answerText("text", undefined)]).toEqual(["Yes", "No", "maybe", ""]);
  });
  it("gives every new column its own key", () => {
    expect(new Set(Array.from({ length: 50 }, () => newField().key)).size).toBe(50);
  });
});
