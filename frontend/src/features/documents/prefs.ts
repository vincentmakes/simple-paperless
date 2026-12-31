/** How this browser shows the document list. What it shows is in the address. */
import { loadPrefs } from "@/hooks/usePrefs";
import { FILTER_SECTIONS, type FilterSection } from "./filters";
import { isGroupKey } from "./groupKeys";

export const COLUMN_IDS = [
  "file_type",
  "title",
  "correspondent",
  "document_type",
  "storage_path",
  "tags",
  "created",
  "added",
  "archive_serial_number",
  "page_count",
  "modified",
  "original_file_name",
] as const;
export type ColumnId = (typeof COLUMN_IDS)[number];

export const AXIS_KEYS = [
  "tags",
  "correspondent",
  "document_type",
  "storage_path",
  "year",
  "month",
] as const;
export type AxisKey = (typeof AXIS_KEYS)[number];

export const SIDEBAR_TABS = ["filters", "columns", "views"] as const;
export type SidebarTab = (typeof SIDEBAR_TABS)[number];

export interface SortChoice {
  column: ColumnId;
  direction: "asc" | "desc";
}

export interface DocumentPrefs {
  groupBy: AxisKey | null;
  /** Ids, dates and fixed words, never a name: see `groupKeys.ts`. */
  collapsed: Partial<Record<AxisKey, string[]>>;
  columnOrder: ColumnId[];
  hiddenColumns: ColumnId[];
  columnWidths: Partial<Record<ColumnId, number>>;
  /** `null`: the default, newest first. */
  sort: SortChoice | null;
  /** `null`: open where there is room for it. */
  sidebarOpen: boolean | null;
  sidebarTab: SidebarTab;
  /** The details above the file in the preview. `null`: open where there is room for them. */
  previewDetails: boolean | null;
  openSections: FilterSection[];
  /**
   * Show storage paths as folders, when grouping by them and in their filter.
   *
   * Version 0.2.0 had this as `nestStoragePaths`, off by default. All preferences are stored
   * together, so its `false` is in every browser that used it, chosen or not. It says nothing
   * about what the user wants, and is not read any more: do not go back to that name.
   */
  storagePathFolders: boolean;
  /** Show tags inside their parents, when grouping by them and in their filter. */
  nestedTags: boolean;
}

/** What `usePrefs` stores them under. */
export const PREFS_KEY = "documents";

/** What is stored for a column is within these; the grid keeps to the upper one while dragging. */
const MIN_COLUMN_WIDTH = 40;
export const MAX_COLUMN_WIDTH = 2000;

export const DEFAULT_SORT: SortChoice = { column: "created", direction: "desc" };

export const DEFAULT_PREFS: DocumentPrefs = {
  groupBy: null,
  collapsed: {},
  columnOrder: [...COLUMN_IDS],
  hiddenColumns: ["storage_path", "modified", "original_file_name"],
  columnWidths: {},
  sort: null,
  sidebarOpen: null,
  sidebarTab: "filters",
  previewDetails: null,
  openSections: ["inbox", "recent", "tags", "correspondent"],
  storagePathFolders: true,
  nestedTags: true,
};

const oneOf = <T extends string>(all: readonly T[], value: unknown): value is T =>
  all.includes(value as T);
const pick = <T extends string>(all: readonly T[], value: unknown): T[] | undefined =>
  Array.isArray(value) ? [...new Set(value.filter((v) => oneOf(all, v)))] : undefined;
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Whether anything about the columns is not as it comes. */
export function columnsChanged(prefs: DocumentPrefs): boolean {
  return (
    prefs.columnOrder.join() !== DEFAULT_PREFS.columnOrder.join() ||
    [...prefs.hiddenColumns].sort().join() !== [...DEFAULT_PREFS.hiddenColumns].sort().join() ||
    Object.keys(prefs.columnWidths).length > 0
  );
}

/** Give a stored order the columns it does not know yet, next to their default neighbour. */
export function completeOrder(order: readonly ColumnId[]): ColumnId[] {
  const result = [...order];
  const next = (known: readonly ColumnId[]) => COLUMN_IDS.find((id) => known.includes(id))!;
  COLUMN_IDS.forEach((id, i) => {
    if (result.includes(id)) return;
    // The first one has only a neighbour after it.
    const at = i > 0 ? result.indexOf(COLUMN_IDS[i - 1]) + 1 : result.indexOf(next(order));
    result.splice(Math.max(at, 0), 0, id);
  });
  return result;
}

export function validatePrefs(raw: Record<string, unknown>): Partial<DocumentPrefs> {
  const order = pick(COLUMN_IDS, raw.columnOrder);
  const hidden = pick(COLUMN_IDS, raw.hiddenColumns);
  // A column that came with an update is unknown to a stored order. It starts
  // out as by default, instead of appearing because nobody ever hid it.
  const added = order && DEFAULT_PREFS.hiddenColumns.filter((id) => !order.includes(id));
  const sort = isRecord(raw.sort) ? raw.sort : {};
  return {
    groupBy: oneOf(AXIS_KEYS, raw.groupBy) ? raw.groupBy : null,
    collapsed: isRecord(raw.collapsed)
      ? Object.fromEntries(
          Object.entries(raw.collapsed).flatMap(([axis, keys]) =>
            oneOf(AXIS_KEYS, axis) && Array.isArray(keys)
              ? [[axis, keys.filter((key) => isGroupKey(axis, key))]]
              : [],
          ),
        )
      : undefined,
    columnOrder: order && completeOrder(order),
    // The title is what a row is known by.
    hiddenColumns:
      hidden && [...new Set([...hidden, ...(added ?? [])])].filter((id) => id !== "title"),
    columnWidths: isRecord(raw.columnWidths)
      ? Object.fromEntries(
          Object.entries(raw.columnWidths).filter(
            ([id, width]) =>
              oneOf(COLUMN_IDS, id) &&
              typeof width === "number" &&
              width >= MIN_COLUMN_WIDTH &&
              width <= MAX_COLUMN_WIDTH,
          ),
        )
      : undefined,
    sort:
      oneOf(COLUMN_IDS, sort.column) && sort.column !== "file_type" && oneOf(["asc", "desc"] as const, sort.direction)
        ? { column: sort.column, direction: sort.direction }
        : null,
    sidebarOpen: typeof raw.sidebarOpen === "boolean" ? raw.sidebarOpen : null,
    sidebarTab: oneOf(SIDEBAR_TABS, raw.sidebarTab) ? raw.sidebarTab : undefined,
    previewDetails: typeof raw.previewDetails === "boolean" ? raw.previewDetails : null,
    openSections: pick(Object.keys(FILTER_SECTIONS) as FilterSection[], raw.openSections),
    storagePathFolders:
      typeof raw.storagePathFolders === "boolean" ? raw.storagePathFolders : undefined,
    nestedTags: typeof raw.nestedTags === "boolean" ? raw.nestedTags : undefined,
  };
}

/**
 * Whether the browser still has keys of collapsed groups that are not valid any more. Up to version
 * 0.7.0 those of folders were the names of storage paths. Not reading them is not enough, they have
 * to leave the browser.
 */
export function storesInvalidGroupKeys(): boolean {
  let invalid = false;
  loadPrefs(PREFS_KEY, DEFAULT_PREFS, (raw) => {
    const valid = validatePrefs(raw);
    invalid = JSON.stringify(raw.collapsed) !== JSON.stringify(valid.collapsed);
    return valid;
  });
  return invalid;
}
