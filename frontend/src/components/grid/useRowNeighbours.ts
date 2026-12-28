import type { GridApi } from "ag-grid-community";
import { useEffect, useReducer, useRef } from "react";
import type { GroupedRow } from "./rowGrouping";
import { displayedNode, isDisplayed, neighbour, positionOf, type RowPosition } from "./rowNeighbours";

interface Neighbours<T> {
  previous: GroupedRow<T> | null;
  next: GroupedRow<T> | null;
}

/**
 * The rows before and after a position, as the grid is sorted and grouped now. A row that has
 * left the list keeps the neighbours it had there, and so does one that was `edited`, wherever
 * the edit has moved it: whoever works through a list goes on where they were. The grid cannot
 * tell such a move from one that a new order of the list has made; only the caller can.
 */
export function useRowNeighbours<T extends { id: number }>(
  api: GridApi | null,
  position: RowPosition | null,
  edited: boolean,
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
  const before = last.current?.rowId === position?.rowId ? last.current?.around : undefined;
  let inPlace = usable !== null && position !== null && isDisplayed(usable, position);
  let around: Neighbours<T> = { previous: null, next: null };
  if (usable && position) {
    around = {
      previous: neighbour<T>(usable, position, -1)?.data ?? null,
      next: neighbour<T>(usable, position, 1)?.data ?? null,
    };
    // With the same row on one side it is where it was; the other one has left the list.
    if (edited && before) {
      inPlace &&= before.previous?.id === around.previous?.id || before.next?.id === around.next?.id;
    }
    if (!inPlace && before) {
      const still = (row: GroupedRow<T> | null) =>
        row && row.id !== position.id && isDisplayed(usable, positionOf(row))
          ? (displayedNode<T>(usable, positionOf(row))?.data ?? null)
          : null;
      const kept = { previous: still(before.previous), next: still(before.next) };
      if (kept.previous || kept.next) around = kept;
    }
  }
  useEffect(() => {
    if (inPlace && position) last.current = { rowId: position.rowId, around };
  });
  return around;
}
