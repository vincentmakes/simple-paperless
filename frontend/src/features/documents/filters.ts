/**
 * The filters of the document list. They live in the address, under the names
 * the gateway uses, so a filtered list can be linked and "back" undoes a step.
 * Only `added_days` is a name of our own: `requestParams` turns it into a date.
 */
import { parseDate, toIsoDate } from "@/lib/dates";
import { isInInbox } from "@/lib/tagTree";
import type { DocumentQuery, DocumentRow, ViewFilters } from "@/types";
import { RECENT_DAYS, recentFrom, type RecentDays } from "./dateRanges";

export type DocumentFilters = Required<
  Omit<DocumentQuery, "page" | "page_size" | "ordering" | "storage_paths_none" | DateParam>
> & { [K in DateParam]: string | null } & {
  /** Added in the last so many days, whatever day it is. Never set together with a date for "added". */
  added_days: RecentDays | null;
};

const ID_LISTS = [
  "tags_all",
  "tags_any",
  "tags_none",
  "correspondents",
  "document_types",
  "storage_paths",
] as const;
const FLAGS = [
  "untagged",
  "no_correspondent",
  "no_document_type",
  "no_storage_path",
  "inbox",
] as const;
const DATES = ["created_from", "created_to", "added_from", "added_to"] as const;
type DateParam = (typeof DATES)[number];

export const NO_FILTERS: DocumentFilters = {
  query: "",
  tags_all: [],
  tags_any: [],
  tags_none: [],
  untagged: false,
  correspondents: [],
  document_types: [],
  storage_paths: [],
  no_correspondent: false,
  no_document_type: false,
  no_storage_path: false,
  created_from: null,
  created_to: null,
  added_from: null,
  added_to: null,
  added_days: null,
  inbox: false,
};

/** The gateway's own limit. */
const MAX_QUERY = 500;
const MAX_ID = 2 ** 31 - 1;

function parseIds(value: string | null): number[] {
  const ids = (value ?? "")
    .split(",")
    .filter((part) => /^\s*\d{1,10}\s*$/.test(part))
    .map(Number)
    .filter((id) => id > 0 && id <= MAX_ID);
  return [...new Set(ids)];
}

/** The id of the saved view in the address. */
export function parseViewId(params: URLSearchParams): number | null {
  const ids = parseIds(params.get("view"));
  return ids.length === 1 ? ids[0] : null;
}

const parseDay = (value: string | null) =>
  value && /^[1-9]\d{3}-\d{2}-\d{2}$/.test(value) && parseDate(value) ? value : null;

const parseRecentDays = (value: string | null): RecentDays | null =>
  RECENT_DAYS.find((days) => String(days) === value) ?? null;

/** Read filters from an address. Whatever makes no sense is left out. */
export function parseFilters(params: URLSearchParams): DocumentFilters {
  const filters: DocumentFilters = {
    ...NO_FILTERS,
    query: (params.get("query") ?? "").trim().slice(0, MAX_QUERY),
  };
  for (const name of ID_LISTS) filters[name] = parseIds(params.get(name));
  for (const name of FLAGS) filters[name] = ["true", "1"].includes(params.get(name) ?? "");
  for (const name of DATES) filters[name] = parseDay(params.get(name));
  filters.added_days = parseRecentDays(params.get("added_days"));
  // One limit on "added" at a time, as in the panel.
  if (filters.added_days) filters.added_from = filters.added_to = null;
  return filters;
}

/** The query string of these filters, without the ones that are not set. */
export function filterParams(filters: DocumentFilters): string {
  // Commas are safe in a query string and keep the address readable.
  const parts: string[] = [];
  const query = filters.query.trim().slice(0, MAX_QUERY);
  if (query) parts.push(`query=${encodeURIComponent(query)}`);
  for (const name of ID_LISTS) if (filters[name].length) parts.push(`${name}=${filters[name].join(",")}`);
  for (const name of FLAGS) if (filters[name]) parts.push(`${name}=true`);
  for (const name of DATES) if (filters[name]) parts.push(`${name}=${filters[name]}`);
  if (filters.added_days) parts.push(`added_days=${filters.added_days}`);
  return parts.join("&");
}

/**
 * What the gateway is asked for these `filterParams`: the period becomes its first day. Do this for
 * each request and not before, for a list can stay open past midnight.
 */
export function requestParams(params: string, today?: Date): string {
  const name = "added_days=";
  return params
    .split("&")
    .flatMap((part) => {
      if (!part.startsWith(name)) return part;
      const days = parseRecentDays(part.slice(name.length));
      return days ? `added_from=${recentFrom(days, today)}` : [];
    })
    .join("&");
}

// ── Saved views ──────────────────────────────────────────────────────────

/**
 * What the gateway stores for these filters: only those that are set. A view has no rule for
 * `added_days`; `useViewActions` refuses to save while it is set.
 */
export function toViewFilters(filters: DocumentFilters): ViewFilters {
  const result: ViewFilters = {};
  const query = filters.query.trim().slice(0, MAX_QUERY);
  if (query) result.query = query;
  for (const name of ID_LISTS) if (filters[name].length) result[name] = [...filters[name]];
  for (const name of FLAGS) if (filters[name]) result[name] = true;
  for (const name of DATES) {
    const day = filters[name];
    if (day) result[name] = day;
  }
  return result;
}

/** The filters of a view, exactly as the address will give them back. */
export function fromViewFilters(view: ViewFilters): DocumentFilters {
  return parseFilters(new URLSearchParams(filterParams({ ...NO_FILTERS, ...view })));
}

/** Whether both find the same documents. The order of the ids says nothing. */
export function sameFilters(a: DocumentFilters, b: DocumentFilters): boolean {
  const canonical = (filters: DocumentFilters) => {
    const sorted = { ...filters };
    for (const name of ID_LISTS) sorted[name] = [...filters[name]].sort((x, y) => x - y);
    return filterParams(sorted);
  };
  return canonical(a) === canonical(b);
}

// ── Sections of the filter panel ─────────────────────────────────────────

export const FILTER_SECTIONS = {
  inbox: ["inbox"],
  recent: ["added_days"],
  tags: ["tags_any", "tags_all", "tags_none", "untagged"],
  correspondent: ["correspondents", "no_correspondent"],
  documentType: ["document_types", "no_document_type"],
  storagePath: ["storage_paths", "no_storage_path"],
  created: ["created_from", "created_to"],
  added: ["added_from", "added_to"],
} as const satisfies Record<string, readonly (keyof DocumentFilters)[]>;
export type FilterSection = keyof typeof FILTER_SECTIONS;

const weight = (value: DocumentFilters[keyof DocumentFilters]) =>
  Array.isArray(value) ? value.length : value ? 1 : 0;

/** How many filters are set, in one section or in all; the search text is not one. */
export function countFilters(filters: DocumentFilters, section?: FilterSection): number {
  const sections = section ? [section] : (Object.keys(FILTER_SECTIONS) as FilterSection[]);
  return sections.reduce((sum, name) => {
    const set = FILTER_SECTIONS[name].reduce((n, filter) => n + weight(filters[filter]), 0);
    // From and to are one range, and one chip.
    return sum + (name === "created" || name === "added" ? Math.min(set, 1) : set);
  }, 0);
}

export function clearSection(filters: DocumentFilters, section: FilterSection): DocumentFilters {
  const empty = Object.fromEntries(FILTER_SECTIONS[section].map((n) => [n, NO_FILTERS[n]]));
  return { ...filters, ...empty };
}

export const clearFilters = (filters: DocumentFilters): DocumentFilters => ({
  ...NO_FILTERS,
  query: filters.query,
});

/**
 * Whether the list is of documents in the inbox: by the switch, or by an inbox tag to have, which
 * is what a saved view on the inbox comes back as. Without inbox tags to go by it is not.
 */
export const filtersOnInbox = (filters: DocumentFilters, inboxTagIds: readonly number[]): boolean =>
  inboxTagIds.length > 0 &&
  (filters.inbox || isInInbox([...filters.tags_all, ...filters.tags_any], inboxTagIds));

// ── Tag match mode ───────────────────────────────────────────────────────

export const TAG_MODES = ["tags_any", "tags_all", "tags_none"] as const;
export type TagMode = (typeof TAG_MODES)[number];

/** The mode the tag list edits: the picked one, unless only another is in use. */
export function activeTagMode(filters: DocumentFilters, picked: TagMode): TagMode {
  if (filters[picked].length) return picked;
  return TAG_MODES.find((mode) => filters[mode].length) ?? picked;
}

/** Match the same tags in another way. */
export function switchTagMode(filters: DocumentFilters, from: TagMode, to: TagMode): DocumentFilters {
  if (from === to) return filters;
  return { ...filters, [to]: [...new Set([...filters[to], ...filters[from]])], [from]: [] };
}

// ── Does a row still match? ──────────────────────────────────────────────

const sharesTag = (ids: readonly number[], row: DocumentRow) => ids.some((id) => row.tags.includes(id));
const within = (day: string, from: string | null, to: string | null) =>
  (!from || day >= from) && (!to || day <= to);

/**
 * Whether an edited document still belongs in the list. The search text is
 * left out: only the server can tell.
 */
export function matchesFilters(
  row: DocumentRow,
  f: DocumentFilters,
  inboxTagIds: readonly number[],
): boolean {
  const added = parseDate(row.added);
  return (
    f.tags_all.every((id) => row.tags.includes(id)) &&
    (f.tags_any.length === 0 || sharesTag(f.tags_any, row)) &&
    !sharesTag(f.tags_none, row) &&
    (!f.untagged || row.tags.length === 0) &&
    (!f.inbox || isInInbox(row.tags, inboxTagIds)) &&
    (f.correspondents.length === 0 || f.correspondents.includes(row.correspondent ?? 0)) &&
    (!f.no_correspondent || row.correspondent === null) &&
    (f.document_types.length === 0 || f.document_types.includes(row.document_type ?? 0)) &&
    (!f.no_document_type || row.document_type === null) &&
    (f.storage_paths.length === 0 || f.storage_paths.includes(row.storage_path ?? 0)) &&
    (!f.no_storage_path || row.storage_path === null) &&
    within(row.created, f.created_from, f.created_to) &&
    (!added || within(toIsoDate(added), f.added_days ? recentFrom(f.added_days) : f.added_from, f.added_to))
  );
}
