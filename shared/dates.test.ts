import { describe, expect, it } from "vitest";
import { addDays, dateOfWeekday, weekdayOf, weekStart, calendarDateInTimeZone, daysBetween, isCalendarDate, isTimeZone, isUtcTimestamp } from "./dates.ts";

describe("isCalendarDate", () => {
  it("accepts real dates, including leap days", () => {
    expect(isCalendarDate("2026-11-25")).toBe(true);
    expect(isCalendarDate("2028-02-29")).toBe(true);
  });

  it.each(["2026-02-30", "2027-02-29", "2026-13-01", "2026-1-5", "2026-11-25T00:00:00Z", "", 20261125, null])(
    "rejects %j",
    (value) => {
      expect(isCalendarDate(value)).toBe(false);
    },
  );
});

describe("isUtcTimestamp", () => {
  it("accepts UTC instants with or without milliseconds", () => {
    expect(isUtcTimestamp("2026-11-25T18:30:00Z")).toBe(true);
    expect(isUtcTimestamp("2026-11-25T18:30:00.123Z")).toBe(true);
  });

  it.each(["2026-11-25", "2026-11-25T18:30:00", "2026-11-25T18:30:00-08:00", "2026-02-30T10:00:00Z", "2026-11-25T24:00:00Z"])(
    "rejects %j",
    (value) => {
      expect(isUtcTimestamp(value)).toBe(false);
    },
  );
});

describe("isTimeZone", () => {
  it("accepts IANA zones and rejects other text", () => {
    expect(isTimeZone("America/Los_Angeles")).toBe(true);
    expect(isTimeZone("Mars/Olympus_Mons")).toBe(false);
    expect(isTimeZone("")).toBe(false);
    expect(isTimeZone(undefined)).toBe(false);
  });
});

describe("calendarDateInTimeZone", () => {
  it("reports the household's day rather than the UTC day in the evening", () => {
    // 9:30 pm on Nov 24 in Los Angeles is already Nov 25 in UTC.
    const instant = new Date("2026-11-25T05:30:00Z");
    expect(calendarDateInTimeZone(instant, "America/Los_Angeles")).toBe("2026-11-24");
    expect(calendarDateInTimeZone(instant, "UTC")).toBe("2026-11-25");
  });

  it("changes exactly at local midnight", () => {
    expect(calendarDateInTimeZone(new Date("2026-11-25T07:59:59Z"), "America/Los_Angeles")).toBe("2026-11-24");
    expect(calendarDateInTimeZone(new Date("2026-11-25T08:00:00Z"), "America/Los_Angeles")).toBe("2026-11-25");
  });

  it("follows daylight saving changes", () => {
    // Clocks spring forward on 2026-03-08: local midnight moves from 08:00Z to 07:00Z.
    expect(calendarDateInTimeZone(new Date("2026-03-08T07:59:59Z"), "America/Los_Angeles")).toBe("2026-03-07");
    expect(calendarDateInTimeZone(new Date("2026-03-09T06:59:59Z"), "America/Los_Angeles")).toBe("2026-03-08");
    expect(calendarDateInTimeZone(new Date("2026-03-09T07:00:00Z"), "America/Los_Angeles")).toBe("2026-03-09");
    // Clocks fall back on 2026-11-01: local midnight returns to 08:00Z.
    expect(calendarDateInTimeZone(new Date("2026-11-02T07:59:59Z"), "America/Los_Angeles")).toBe("2026-11-01");
    expect(calendarDateInTimeZone(new Date("2026-11-02T08:00:00Z"), "America/Los_Angeles")).toBe("2026-11-02");
  });
});

describe("daysBetween", () => {
  it("counts calendar days across months, leap days, and daylight saving changes", () => {
    expect(daysBetween("2026-11-25", "2026-11-25")).toBe(0);
    expect(daysBetween("2026-11-18", "2026-11-25")).toBe(7);
    expect(daysBetween("2026-03-07", "2026-03-09")).toBe(2);
    expect(daysBetween("2028-02-28", "2028-03-01")).toBe(2);
    expect(daysBetween("2026-11-25", "2026-11-24")).toBe(-1);
  });
});

describe("planning weeks", () => {
  // 2026-11-23 is a Monday.
  it("names the weekday of a date", () => {
    expect(["2026-11-23", "2026-11-27", "2026-11-28", "2026-11-29"].map(weekdayOf)).toEqual(["mon", "fri", "sat", "sun"]);
  });

  it("starts every week on its Monday, including for a Sunday", () => {
    expect(weekStart("2026-11-23")).toBe("2026-11-23");
    expect(weekStart("2026-11-26")).toBe("2026-11-23");
    expect(weekStart("2026-11-29")).toBe("2026-11-23");
    expect(weekStart("2026-11-30")).toBe("2026-11-30");
    expect(weekStart("2027-01-01")).toBe("2026-12-28");
  });

  it("finds the date of each weekday, across month ends, leap days, and clock changes", () => {
    expect(dateOfWeekday("2026-11-30", "mon")).toBe("2026-11-30");
    expect(dateOfWeekday("2026-11-30", "sun")).toBe("2026-12-06");
    expect(dateOfWeekday("2028-02-28", "wed")).toBe("2028-03-01");
    // Clocks change on 2026-03-08 and 2026-11-01 in the United States.
    expect(addDays("2026-03-07", 2)).toBe("2026-03-09");
    expect(addDays("2026-11-02", -7)).toBe("2026-10-26");
  });
});
