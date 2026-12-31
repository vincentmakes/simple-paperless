import { quickRange, recentFrom } from "./dateRanges";

it.each([
  ["thisMonth", new Date(2024, 1, 10), "2024-02-01", "2024-02-29"],
  ["last3Months", new Date(2026, 4, 31), "2026-02-28", "2026-05-31"],
  ["last3Months", new Date(2026, 1, 15), "2025-11-15", "2026-02-15"],
  ["thisYear", new Date(2026, 5, 1), "2026-01-01", "2026-12-31"],
  ["lastYear", new Date(2026, 0, 1), "2025-01-01", "2025-12-31"],
] as const)("%s", (range, today, from, to) => {
  expect(quickRange(range, today)).toEqual({ from, to });
});

it.each([
  [1, new Date(2026, 4, 12, 23, 59), "2026-05-11"],
  [1, new Date(2026, 2, 1), "2026-02-28"],
  [7, new Date(2024, 2, 3), "2024-02-25"],
  [30, new Date(2026, 0, 5, 0, 1), "2025-12-06"],
] as const)("the last %s days begin on the day that many days ago", (days, today, from) => {
  expect(recentFrom(days, today)).toBe(from);
});
