/**
 * How this browser shows a saved view: what Paperless-ngx has no place for that
 * this app could use. Kept per user of the browser and id of the view.
 */
import { AXIS_KEYS, isRecord, validatePrefs, type DocumentPrefs } from "../prefs";

export type ViewDisplay = Pick<
  DocumentPrefs,
  "groupBy" | "storagePathFolders" | "nestedTags" | "columnOrder" | "hiddenColumns"
>;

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

export function validateDisplays(raw: Record<string, unknown>): Partial<ViewDisplays> {
  if (!isRecord(raw.byView)) return {};
  const entries = Object.entries(raw.byView).flatMap(([id, value]) => {
    if (!/^[1-9]\d{0,9}$/.test(id) || !isRecord(value)) return [];
    const display = validateDisplay(value);
    return Object.keys(display).length > 0 ? [[id, display] as const] : [];
  });
  return { byView: Object.fromEntries(entries) };
}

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
