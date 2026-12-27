/**
 * What is selected in a grid, by the rows' own ids.
 *
 * The grid's selection is about row instances, and forgets rows that are
 * collapsed away or regrouped. So the set of ids is the truth, and the grid's
 * checkboxes mirror it: a row shown in two groups is one selected row, ticked
 * in both, and it stays selected while its group is collapsed.
 */
import type { GridApi, IRowNode, SelectionEventSourceType } from "ag-grid-community";
import { useSyncExternalStore } from "react";
import type { GroupedRow } from "./rowGrouping";

export type SelectedIds = ReadonlySet<number>;

export interface SelectionStore {
  get: () => SelectedIds;
  set: (ids: Iterable<number>) => void;
  toggle: (ids: Iterable<number>, selected: boolean) => void;
  clear: () => void;
  subscribe: (listener: () => void) => () => void;
}

export function createSelectionStore(): SelectionStore {
  let ids: SelectedIds = new Set();
  const listeners = new Set<() => void>();
  const set = (next: Iterable<number>) => {
    const candidate = new Set(next);
    if (candidate.size === ids.size && [...candidate].every((id) => ids.has(id))) return;
    ids = candidate;
    for (const listener of [...listeners]) listener();
  };
  return {
    get: () => ids,
    set,
    toggle: (changed, selected) => {
      const next = new Set(ids);
      for (const id of changed) {
        if (selected) next.add(id);
        else next.delete(id);
      }
      set(next);
    },
    clear: () => set([]),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

const NOTHING: SelectedIds = new Set();

/** The selected ids; re-renders when they change. */
export function useSelectedIds(store: SelectionStore | null): SelectedIds {
  return useSyncExternalStore(
    store?.subscribe ?? (() => () => {}),
    store?.get ?? (() => NOTHING),
  );
}

export type CheckState = "none" | "some" | "all";

export function checkState(ids: readonly number[], selected: SelectedIds): CheckState {
  let count = 0;
  for (const id of ids) if (selected.has(id)) count += 1;
  if (count === 0) return "none";
  return count === ids.length ? "all" : "some";
}

type Node = Pick<IRowNode, "data" | "isSelected">;
const leafId = (node: Node): number | null => {
  const row = node.data as GroupedRow<{ id: number }> | undefined;
  return row && !row.__group ? row.id : null;
};

/**
 * The selection after the user ticked or unticked rows in the grid. Before
 * that every instance agreed with `current`, so whichever disagrees now is the
 * one that was changed, and it decides for its siblings in other groups.
 */
export function selectionFromNodes(nodes: Iterable<Node>, current: SelectedIds): Set<number> {
  const next = new Set(current);
  for (const node of nodes) {
    const id = leafId(node);
    if (id === null) continue;
    const selected = node.isSelected() === true;
    if (selected === current.has(id)) continue;
    if (selected) next.add(id);
    else next.delete(id);
  }
  return next;
}

/** Sources of a selection event that are the user's doing, not ours or a new row list. */
const USER_SOURCES: ReadonlySet<SelectionEventSourceType> = new Set([
  "checkboxSelected",
  "rowClicked",
  "spaceKey",
  "keyboardSelectAll",
  "uiSelectAll",
] satisfies SelectionEventSourceType[]);

export const isUserSelection = (source: SelectionEventSourceType) => USER_SOURCES.has(source);

/** Tick exactly the rows whose id is selected. */
export function mirrorSelection(api: GridApi, selected: SelectedIds): void {
  const change = { on: [] as IRowNode[], off: [] as IRowNode[] };
  api.forEachNode((node) => {
    const id = leafId(node);
    if (id === null) return;
    const want = selected.has(id);
    if (want !== (node.isSelected() === true)) change[want ? "on" : "off"].push(node);
  });
  if (change.on.length) api.setNodesSelected({ nodes: change.on, newValue: true });
  if (change.off.length) api.setNodesSelected({ nodes: change.off, newValue: false });
}
