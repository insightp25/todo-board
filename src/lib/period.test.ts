import { describe, expect, it } from "vitest";
import {
  currentKeys,
  dayKey,
  describePeriod,
  isoWeeksInYear,
  isValidPeriodKey,
  keyFor,
  parentKeyOf,
  shiftKey,
  weekKey,
  yearKey,
} from "./period";

// Expected values below are derived from the calendar, not from the code:
// 2026-12-05 is a Saturday in ISO week 49 (Mon 2026-11-30 .. Sun 2026-12-06);
// 2026 starts on a Thursday, so it has 53 ISO weeks (W53 = 2026-12-28 .. 2027-01-03).
const kst = (iso: string) => new Date(`${iso}+09:00`);

describe("period keys (KST, ISO week, Monday start)", () => {
  it("maps an instant to day / week / year keys", () => {
    const d = kst("2026-12-05T12:00:00");
    expect(dayKey(d)).toBe("2026-12-05");
    expect(weekKey(d)).toBe("2026-W49");
    expect(yearKey(d)).toBe("2026");
    expect(currentKeys(d)).toEqual({ day: "2026-12-05", week: "2026-W49", year: "2026" });
    expect(keyFor("week", d)).toBe("2026-W49");
  });

  it("keeps Sunday 23:59 KST in the current week", () => {
    expect(weekKey(kst("2026-12-06T23:59:00"))).toBe("2026-W49");
    expect(dayKey(kst("2026-12-06T23:59:00"))).toBe("2026-12-06");
  });

  it("moves Monday 00:00 KST to the next week", () => {
    expect(weekKey(kst("2026-12-07T00:00:00"))).toBe("2026-W50");
    expect(dayKey(kst("2026-12-07T00:00:00"))).toBe("2026-12-07");
  });

  it("uses KST rather than UTC for the date boundary", () => {
    // 2026-12-06T15:00Z is Monday 00:00 in KST but still Sunday in UTC.
    const instant = new Date("2026-12-06T15:00:00Z");
    expect(dayKey(instant)).toBe("2026-12-07");
    expect(weekKey(instant)).toBe("2026-W50");
    // One millisecond earlier is still Sunday in KST.
    expect(weekKey(new Date("2026-12-06T14:59:59.999Z"))).toBe("2026-W49");
  });

  it("handles the 2026/2027 year boundary (2026 has 53 ISO weeks)", () => {
    expect(weekKey(kst("2026-12-28T00:00:00"))).toBe("2026-W53");
    expect(weekKey(kst("2027-01-03T23:59:59"))).toBe("2026-W53");
    expect(weekKey(kst("2027-01-04T00:00:00"))).toBe("2027-W01");
    // Calendar year and ISO week-year differ here: 2027-01-01 is in 2026-W53.
    expect(yearKey(kst("2027-01-01T10:00:00"))).toBe("2027");
    expect(weekKey(kst("2027-01-01T10:00:00"))).toBe("2026-W53");
  });

  it("assigns early January days of week 1 to the ISO year that owns the Thursday", () => {
    // 2025-12-29 (Mon) belongs to 2026-W01 because 2026-01-01 is a Thursday.
    expect(weekKey(kst("2025-12-29T09:00:00"))).toBe("2026-W01");
    expect(weekKey(kst("2025-12-28T23:59:00"))).toBe("2025-W52");
  });

  it("counts ISO weeks per year", () => {
    expect(isoWeeksInYear(2026)).toBe(53);
    expect(isoWeeksInYear(2027)).toBe(52);
    expect(isoWeeksInYear(2020)).toBe(53);
  });
});

describe("isValidPeriodKey", () => {
  it("validates day keys as real dates", () => {
    expect(isValidPeriodKey("day", "2026-12-05")).toBe(true);
    expect(isValidPeriodKey("day", "2028-02-29")).toBe(true);
    expect(isValidPeriodKey("day", "2027-02-29")).toBe(false);
    expect(isValidPeriodKey("day", "2026-13-01")).toBe(false);
    expect(isValidPeriodKey("day", "2026-12-5")).toBe(false);
  });

  it("validates week keys including the 53rd week", () => {
    expect(isValidPeriodKey("week", "2026-W49")).toBe(true);
    expect(isValidPeriodKey("week", "2026-W53")).toBe(true);
    expect(isValidPeriodKey("week", "2027-W53")).toBe(false);
    expect(isValidPeriodKey("week", "2026-W00")).toBe(false);
    expect(isValidPeriodKey("week", "2026-49")).toBe(false);
  });

  it("only accepts years 1000-9999", () => {
    expect(isValidPeriodKey("year", "0026")).toBe(false);
    expect(isValidPeriodKey("year", "0999")).toBe(false);
    expect(isValidPeriodKey("year", "1000")).toBe(true);
    expect(isValidPeriodKey("day", "0050-01-01")).toBe(false);
    expect(isValidPeriodKey("week", "0999-W01")).toBe(false);
  });

  it("validates year keys", () => {
    expect(isValidPeriodKey("year", "2026")).toBe(true);
    expect(isValidPeriodKey("year", "26")).toBe(false);
    expect(isValidPeriodKey("year", "2026-12")).toBe(false);
  });
});

describe("shiftKey", () => {
  it("moves days across month, year and leap-day boundaries", () => {
    expect(shiftKey("day", "2026-12-05", 1)).toBe("2026-12-06");
    expect(shiftKey("day", "2026-12-31", 1)).toBe("2027-01-01");
    expect(shiftKey("day", "2027-01-01", -1)).toBe("2026-12-31");
    expect(shiftKey("day", "2028-02-28", 1)).toBe("2028-02-29");
    expect(shiftKey("day", "2028-02-29", 1)).toBe("2028-03-01");
    expect(shiftKey("day", "2027-02-28", 1)).toBe("2027-03-01");
    expect(shiftKey("day", "2026-12-05", 0)).toBe("2026-12-05");
    expect(shiftKey("day", "2026-12-05", -30)).toBe("2026-11-05");
  });

  it("moves weeks across the 2026-W53 / 2027-W01 boundary in both directions", () => {
    expect(shiftKey("week", "2026-W49", 1)).toBe("2026-W50");
    expect(shiftKey("week", "2026-W52", 1)).toBe("2026-W53");
    expect(shiftKey("week", "2026-W53", 1)).toBe("2027-W01");
    expect(shiftKey("week", "2027-W01", -1)).toBe("2026-W53");
    expect(shiftKey("week", "2026-W53", -1)).toBe("2026-W52");
  });

  it("skips week 53 in years that only have 52 weeks", () => {
    expect(shiftKey("week", "2027-W52", 1)).toBe("2028-W01");
    expect(shiftKey("week", "2028-W01", -1)).toBe("2027-W52");
    expect(shiftKey("week", "2020-W53", 1)).toBe("2021-W01");
    expect(shiftKey("week", "2021-W01", -1)).toBe("2020-W53");
  });

  it("moves by many steps and by year", () => {
    // W50, W51, W52, W53, then 2027-W01
    expect(shiftKey("week", "2026-W49", 5)).toBe("2027-W01");
    expect(shiftKey("week", "2026-W49", 6)).toBe("2027-W02");
    expect(shiftKey("week", "2026-W49", -49)).toBe("2025-W52");
    expect(shiftKey("year", "2026", 1)).toBe("2027");
    expect(shiftKey("year", "2026", -26)).toBe("2000");
  });

  it("returns null past the supported years", () => {
    expect(shiftKey("year", "9999", 1)).toBeNull();
    expect(shiftKey("year", "1000", -1)).toBeNull();
    expect(shiftKey("day", "1000-01-01", -1)).toBeNull();
    expect(shiftKey("day", "9999-12-31", 1)).toBeNull();
    expect(shiftKey("week", "9999-W52", 1)).toBeNull();
    expect(shiftKey("year", "1000", 1)).toBe("1001");
  });

  it("rejects an invalid key", () => {
    expect(() => shiftKey("week", "2026-12-05", 1)).toThrow(RangeError);
    expect(() => shiftKey("day", "2026-02-30", 1)).toThrow(RangeError);
  });

  // Cross-check against weekKey()/dayKey(), which take a different route
  // (instants) than shiftKey() (key arithmetic). Every day of 2019-2030.
  it("agrees with instant-based keys for every day of 2019-2030", () => {
    const start = Date.UTC(2019, 0, 1, 3); // 12:00 KST, safely mid-day
    const end = Date.UTC(2030, 11, 31, 3);
    for (let t = start; t <= end; t += 24 * 60 * 60 * 1000) {
      const now = new Date(t);
      for (const delta of [-8, -1, 1, 9]) {
        const later = new Date(t + delta * 24 * 60 * 60 * 1000);
        expect(shiftKey("day", dayKey(now), delta)).toBe(dayKey(later));
        const weekLater = new Date(t + delta * 7 * 24 * 60 * 60 * 1000);
        expect(shiftKey("week", weekKey(now), delta)).toBe(weekKey(weekLater));
      }
    }
  });
});

describe("describePeriod", () => {
  it("describes a day with its weekday", () => {
    expect(describePeriod("day", "2026-12-05")).toBe("2026년 12월 5일 (토)");
    expect(describePeriod("day", "2027-01-01")).toBe("2027년 1월 1일 (금)");
  });

  it("describes a week with its Monday-Sunday range", () => {
    expect(describePeriod("week", "2026-W49")).toBe("2026년 49주차 (11/30 – 12/6)");
    expect(describePeriod("week", "2026-W53")).toBe("2026년 53주차 (12/28 – 1/3)");
    expect(describePeriod("week", "2027-W01")).toBe("2027년 1주차 (1/4 – 1/10)");
  });

  it("describes a year", () => {
    expect(describePeriod("year", "2026")).toBe("2026년");
  });
});

describe("parentKeyOf", () => {
  it("finds the week of a day and the year of a week", () => {
    expect(parentKeyOf("day", "2026-12-05")).toEqual({ period: "week", key: "2026-W49" });
    expect(parentKeyOf("day", "2026-12-07")).toEqual({ period: "week", key: "2026-W50" });
    expect(parentKeyOf("day", "2027-01-01")).toEqual({ period: "week", key: "2026-W53" });
    expect(parentKeyOf("week", "2026-W49")).toEqual({ period: "year", key: "2026" });
    expect(parentKeyOf("week", "2027-W01")).toEqual({ period: "year", key: "2027" });
  });

  it("gives years no parent", () => {
    expect(parentKeyOf("year", "2026")).toBeNull();
  });
});
