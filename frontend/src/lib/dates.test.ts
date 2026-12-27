import { formatDate, formatDateTime, formatRelative, parseDate, toIsoDate } from "./dates";
import { formatBytes } from "./formatBytes";

const originalTz = process.env.TZ;
afterEach(() => {
  process.env.TZ = originalTz;
});

it.each(["America/Los_Angeles", "UTC", "Pacific/Auckland"])(
  "keeps a date-only value on its day in %s",
  (tz) => {
    process.env.TZ = tz;
    expect(formatDate("2026-03-04")).toBe("Mar 4, 2026");
    expect(toIsoDate(parseDate("2026-03-04") as Date)).toBe("2026-03-04");
  },
);

it("shows a timestamp in the local zone", () => {
  process.env.TZ = "America/Los_Angeles";
  expect(formatDate("2026-03-06T02:12:44+00:00")).toBe("Mar 5, 2026");
  expect(formatDateTime("2026-03-06T02:12:44+00:00")).toMatch(/Mar 5, 2026.*6:12\sPM/);
});

it.each([null, undefined, "", "nonsense", "2026-02-31"])("answers '' for %s", (value) => {
  expect(formatDate(value)).toBe("");
  expect(formatDateTime(value)).toBe("");
  expect(formatRelative(value)).toBe("");
});

it("describes the distance to now", () => {
  const now = new Date(2026, 2, 10, 23, 30);
  expect(formatRelative("2026-03-10", now)).toBe("today");
  expect(formatRelative("2026-03-09", now)).toBe("yesterday");
  expect(formatRelative("2026-03-11", now)).toBe("tomorrow");
  expect(formatRelative("2025-03-10", now)).toBe("last year");
  expect(formatRelative(new Date(now.getTime() - 3 * 3_600_000).toISOString(), now)).toBe("3 hours ago");
  expect(formatRelative(now.toISOString(), now)).toBe("now");
});

it("counts calendar days across a clock change", () => {
  process.env.TZ = "America/New_York";
  // Clocks go forward on 2026-03-08.
  expect(formatRelative("2026-03-08", new Date(2026, 2, 9, 12))).toBe("yesterday");
});

it("formats byte sizes", () => {
  expect(formatBytes(0)).toBe("0 bytes");
  expect(formatBytes(1536)).toBe("1.5 kB");
  expect(formatBytes(1024 * 1024 - 1)).toBe("1 MB");
  expect(formatBytes(100 * 1024 * 1024)).toBe("100 MB");
  expect(formatBytes(NaN)).toBe("");
});
