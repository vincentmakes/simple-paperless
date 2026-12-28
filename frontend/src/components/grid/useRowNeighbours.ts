import type { GridApi } from "ag-grid-community";
import { useEffect, useReducer, useRef } from "react";
import type { GroupedRow } from "./rowGrouping";
import { displayedNode, isDisplayed, neighbour, positionOf, type RowPosition } from "./rowNeighbours";

interface Neighbours<T> {
  previous: GroupedRow<T> | null;
  next: GroupedRow<T> | null;
}

/**
 * The rows before and after a position, as the grid is sorted and grouped now. A row that an
 * edit has just taken out of its place, or out of the list, keeps the neighbours it had there:
 * whoever works through a list goes on where they were.
 */
export function useRowNeighbours<T extends { id: number }>(
  api: GridApi | null,
  position: RowPosition | null,
): Neighbours<T> {
  const [, update] = useReducer((n: number) => n + 1, 0);
  const active = position !== null;
  useEffect(() => {
    if (!api || !active) return;
    api.addEventListener("modelUpdated", update);
    return () => {
      if (!api.isDestroyed()) api.removeEventListener("modelUpdated", update);
    };
  }, [api, active]);

  const last = useRef<{ rowId: string; around: Neighbours<T> } | null>(null);
  const usable = api && !api.isDestroyed() ? api : null;
  const inPlace = usable !== null && position !== null && isDisplayed(usable, position);
  let around: Neighbours<T> = { previous: null, next: null };
  if (usable && position) {
    const before = !inPlace && last.current?.rowId === position.rowId ? last.current.around : null;
    const still = (row: GroupedRow<T> | null | undefined) =>
      row && row.id !== position.id && isDisplayed(usable, positionOf(row))
        ? (displayedNode<T>(usable, positionOf(row))?.data ?? null)
        : null;
    around = { previous: still(before?.previous), next: still(before?.next) };
    if (!around.previous && !around.next) {
      around = {
        previous: neighbour<T>(usable, position, -1)?.data ?? null,
        next: neighbour<T>(usable, position, 1)?.data ?? null,
      };
    }
  }
  useEffect(() => {
    if (inPlace && position) last.current = { rowId: position.rowId, around };
  });
  return around;
}
