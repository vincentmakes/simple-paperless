import type { GridApi, IRowNode } from "ag-grid-community";
import { gridRowId, type GroupedRow } from "./rowGrouping";

/** One row on screen. A document in several groups has several of them. */
export interface RowPosition {
  id: number;
  /** See `gridRowId`. */
  rowId: string;
}

export const positionOf = (row: GroupedRow<{ id: number }>): RowPosition => ({
  id: row.id,
  rowId: gridRowId(row),
});

/** The same row in a new list, or else the first one of its document that is not in a closed group. */
export function instanceOf<T extends { id: number }>(
  rows: readonly GroupedRow<T>[],
  { id, rowId }: RowPosition,
): GroupedRow<T> | undefined {
  const instances = rows.filter((row) => row.id === id && !row.__group);
  return instances.find((row) => gridRowId(row) === rowId) ?? instances[0];
}

type Node<T> = IRowNode<GroupedRow<T>>;
type Api = Pick<GridApi, "getRowNode" | "getDisplayedRowAtIndex" | "getDisplayedRowCount">;

/** Whether this very row is on screen, not just another one of the same document. */
export function isDisplayed(api: Api, position: RowPosition): boolean {
  const node = api.getRowNode(position.rowId) as Node<{ id: number }> | undefined;
  return node !== undefined && node.rowIndex !== null && node.data?.id === position.id;
}

/**
 * The displayed row at `position`. When that one is not displayed any more
 * (grouped differently, its group collapsed), the first one with the same id.
 */
export function displayedNode<T extends { id: number }>(
  api: Api,
  position: RowPosition,
): Node<T> | null {
  if (isDisplayed(api, position)) return api.getRowNode(position.rowId) as Node<T>;
  const count = api.getDisplayedRowCount();
  for (let i = 0; i < count; i += 1) {
    const node = api.getDisplayedRowAtIndex(i) as Node<T> | undefined;
    if (node?.data && !node.data.__group && node.data.id === position.id) return node;
  }
  return null;
}

/** Which rows count for a caller. Left out: all of them. Group headers never do. */
type Wanted<T> = (row: GroupedRow<T>) => boolean;

/** The first wanted row on screen from an index on, that one included. */
function displayedFrom<T extends { id: number }>(
  api: Api,
  index: number,
  step: 1 | -1,
  wanted: Wanted<T>,
): Node<T> | null {
  const count = api.getDisplayedRowCount();
  for (let i = index; i >= 0 && i < count; i += step) {
    const node = api.getDisplayedRowAtIndex(i) as Node<T> | undefined;
    if (node?.data && !node.data.__group && wanted(node.data)) return node;
  }
  return null;
}

/**
 * The next wanted row on screen in one direction, `null` at the end. It skips the
 * same id under the next header: going there would look as if nothing had happened.
 */
export function neighbour<T extends { id: number }>(
  api: Api,
  position: RowPosition,
  step: 1 | -1,
  wanted: Wanted<T> = () => true,
): Node<T> | null {
  const from = displayedNode<T>(api, position)?.rowIndex;
  if (from == null) return null;
  return displayedFrom<T>(api, from + step, step, (row) => row.id !== position.id && wanted(row));
}

/**
 * Scrolls to a row, with a neighbour on either side: neither the pinned group header nor the bar for
 * a selection covers it then.
 */
export function bringIntoView(api: Pick<GridApi, "ensureIndexVisible" | "getDisplayedRowCount">, index: number) {
  const last = api.getDisplayedRowCount() - 1;
  for (const i of [index + 2, index - 1, index]) {
    api.ensureIndexVisible(Math.min(Math.max(i, 0), last));
  }
}

/** The first wanted row on screen, from the top. */
export const firstDisplayed = <T extends { id: number }>(api: Api, wanted: Wanted<T>): Node<T> | null =>
  displayedFrom(api, 0, 1, wanted);
