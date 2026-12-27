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
