import { toIsoDate } from "@/lib/dates";

export const QUICK_RANGES = ["thisMonth", "last3Months", "thisYear", "lastYear"] as const;
export type QuickRange = (typeof QUICK_RANGES)[number];

/** The periods "Recently added" offers, in days. */
export const RECENT_DAYS = [1, 7, 30] as const;
export type RecentDays = (typeof RECENT_DAYS)[number];

/** The first day of the last `days` days, seen from `today`: nothing younger than that is left out. */
export const recentFrom = (days: RecentDays, today: Date = new Date()): string =>
  toIsoDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() - days));

/** First and last day of a quick range, seen from `today`. */
export function quickRange(range: QuickRange, today: Date = new Date()): { from: string; to: string } {
  const [year, month] = [today.getFullYear(), today.getMonth()];
  const days = (from: Date, to: Date) => ({ from: toIsoDate(from), to: toIsoDate(to) });
  switch (range) {
    case "thisMonth":
      return days(new Date(year, month, 1), new Date(year, month + 1, 0));
    case "last3Months": {
      // 31 May minus three months is the end of February, not early March.
      const lastDay = new Date(year, month - 2, 0).getDate();
      return days(new Date(year, month - 3, Math.min(today.getDate(), lastDay)), today);
    }
    case "thisYear":
      return days(new Date(year, 0, 1), new Date(year, 11, 31));
    case "lastYear":
      return days(new Date(year - 1, 0, 1), new Date(year - 1, 11, 31));
  }
}
