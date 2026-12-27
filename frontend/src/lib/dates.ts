import i18n from "@/i18n";

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * The locale dates are written in: the browser's regional variant of the UI
 * language when it has one (en-GB, en-US), else the UI language.
 */
function dateLocale(): string {
  const language = i18n.resolvedLanguage ?? "en";
  const regional = navigator.languages?.find((l) => l === language || l.startsWith(`${language}-`));
  return regional ?? language;
}

/**
 * Parse an API date. A date-only string is a calendar day, so it becomes local
 * midnight: `new Date("2026-03-04")` would be UTC, the day before in America.
 */
export function parseDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const match = DATE_ONLY.exec(value);
  if (match) {
    const [y, m, d] = match.slice(1).map(Number);
    const date = new Date(y, m - 1, d);
    date.setFullYear(y);
    return date.getMonth() === m - 1 && date.getDate() === d ? date : null;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** The local calendar day as `YYYY-MM-DD`. */
export function toIsoDate(date: Date): string {
  const pad = (n: number, width = 2) => String(n).padStart(width, "0");
  return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function todayIsoDate(): string {
  return toIsoDate(new Date());
}

/** "4 Mar 2026". An empty or invalid value gives "". */
export function formatDate(value: string | null | undefined): string {
  const date = parseDate(value);
  return date ? new Intl.DateTimeFormat(dateLocale(), { dateStyle: "medium" }).format(date) : "";
}

export function formatDateTime(value: string | null | undefined): string {
  const date = parseDate(value);
  if (!date) return "";
  return new Intl.DateTimeFormat(dateLocale(), {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

const DAY = 86_400_000;
const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * DAY],
  ["month", 30 * DAY],
  ["week", 7 * DAY],
  ["day", DAY],
  ["hour", 3_600_000],
  ["minute", 60_000],
];

/** "yesterday", "3 hours ago". A date-only value is compared by calendar day. */
export function formatRelative(value: string | null | undefined, now: Date = new Date()): string {
  const date = parseDate(value);
  if (!date || !value) return "";
  const format = new Intl.RelativeTimeFormat(dateLocale(), { numeric: "auto" });
  const dateOnly = DATE_ONLY.test(value);
  const reference = dateOnly
    ? new Date(now.getFullYear(), now.getMonth(), now.getDate())
    : now;
  // Rounding a date-only difference absorbs the hour a clock change adds.
  const diff = dateOnly
    ? Math.round((date.getTime() - reference.getTime()) / DAY) * DAY
    : date.getTime() - reference.getTime();
  for (const [unit, size] of UNITS) {
    if (Math.abs(diff) >= size) return format.format(Math.trunc(diff / size), unit);
  }
  return dateOnly ? format.format(0, "day") : format.format(0, "second");
}
