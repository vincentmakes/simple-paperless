/**
 * How a saved view looks: what a view of Paperless-ngx has no field for. It is kept in the user's
 * settings there, through the gateway, and in this browser as long as it is not there.
 */
import type { ViewDisplay as SentDisplay } from "@/types";
import { AXIS_KEYS, isRecord, validatePrefs, type DocumentPrefs } from "../prefs";

export type ViewDisplay = Pick<
  DocumentPrefs,
  "groupBy" | "storagePathFolders" | "nestedTags" | "columnOrder" | "hiddenColumns"
>;

/** Those of this browser, per user of it and by the id of the view. */
export interface ViewDisplays {
  /** What a stored entry lacks stays as it is when the view is opened. */
  byView: Record<string, Partial<ViewDisplay>>;
}

export const NO_DISPLAYS: ViewDisplays = { byView: {} };

export const displayOf = (prefs: DocumentPrefs): ViewDisplay => ({
  groupBy: prefs.groupBy,
  storagePathFolders: prefs.storagePathFolders,
  nestedTags: prefs.nestedTags,
  columnOrder: prefs.columnOrder,
  hiddenColumns: prefs.hiddenColumns,
});

function validateDisplay(raw: Record<string, unknown>): Partial<ViewDisplay> {
  const { groupBy, storagePathFolders, nestedTags, columnOrder, hiddenColumns } =
    validatePrefs(raw);
  const known = raw.groupBy === null || AXIS_KEYS.some((key) => key === raw.groupBy);
  return {
    // Something unknown is no choice to show the list ungrouped.
    ...(known && { groupBy }),
    ...(storagePathFolders !== undefined && { storagePathFolders }),
    ...(nestedTags !== undefined && { nestedTags }),
    ...(columnOrder && { columnOrder }),
    ...(hiddenColumns && { hiddenColumns }),
  };
}

export const toServer = (display: ViewDisplay): SentDisplay => ({
  group_by: display.groupBy,
  storage_path_folders: display.storagePathFolders,
  nested_tags: display.nestedTags,
  column_order: display.columnOrder,
  hidden_columns: display.hiddenColumns,
});

/**
 * Undefined when there is nothing in it to use. Checked like what this browser stored: it may have
 * been written by another version of the app.
 */
export function fromServer(sent: Partial<SentDisplay> | undefined): Partial<ViewDisplay> | undefined {
  if (!isRecord(sent)) return undefined;
  const display = validateDisplay({
    groupBy: sent.group_by,
    storagePathFolders: sent.storage_path_folders,
    nestedTags: sent.nested_tags,
    columnOrder: sent.column_order,
    hiddenColumns: sent.hidden_columns,
  });
  return Object.keys(display).length > 0 ? display : undefined;
}

export function validateDisplays(raw: Record<string, unknown>): Partial<ViewDisplays> {
  if (!isRecord(raw.byView)) return {};
  const entries = Object.entries(raw.byView).flatMap(([id, value]) => {
    if (!/^[1-9]\d{0,9}$/.test(id) || !isRecord(value)) return [];
    const display = validateDisplay(value);
    return Object.keys(display).length > 0 ? [[id, display] as const] : [];
  });
  return { byView: Object.fromEntries(entries) };
}

export const withoutEntry = ({ byView }: ViewDisplays, id: number): ViewDisplays => ({
  byView: Object.fromEntries(Object.entries(byView).filter(([key]) => key !== String(id))),
});

/**
 * Without the entries of views that are gone; the same object when there are none.
 * An entry that is not in `seen` is newer than the ids, and stays.
 */
export function keepExisting(
  displays: ViewDisplays,
  ids: readonly number[],
  seen = displays,
): ViewDisplays {
  const existing = new Set(ids.map(String));
  const kept = Object.entries(displays.byView).filter(
    ([id]) => existing.has(id) || !(id in seen.byView),
  );
  if (kept.length === Object.keys(displays.byView).length) return displays;
  return { byView: Object.fromEntries(kept) };
}
