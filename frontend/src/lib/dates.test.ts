import { formatDate, formatDateTime, parseDate, toIsoDate } from "./dates";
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
});

it("formats byte sizes", () => {
  expect(formatBytes(0)).toBe("0 bytes");
  expect(formatBytes(1536)).toBe("1.5 kB");
  expect(formatBytes(1024 * 1024 - 1)).toBe("1 MB");
  expect(formatBytes(100 * 1024 * 1024)).toBe("100 MB");
  expect(formatBytes(NaN)).toBe("");
});
