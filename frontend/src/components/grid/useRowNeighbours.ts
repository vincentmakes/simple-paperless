import type { GridApi } from "ag-grid-community";
import { useEffect, useReducer } from "react";
import type { GroupedRow } from "./rowGrouping";
import { neighbour, type RowPosition } from "./rowNeighbours";

/** The rows before and after a position, as the grid is sorted and grouped now. */
export function useRowNeighbours<T extends { id: number }>(
  api: GridApi | null,
  position: RowPosition | null,
): { previous: GroupedRow<T> | null; next: GroupedRow<T> | null } {
  const [, update] = useReducer((n: number) => n + 1, 0);
  const active = position !== null;
  useEffect(() => {
    if (!api || !active) return;
    api.addEventListener("modelUpdated", update);
    return () => {
      if (!api.isDestroyed()) api.removeEventListener("modelUpdated", update);
    };
  }, [api, active]);
  if (!api || api.isDestroyed() || !position) return { previous: null, next: null };
  return {
    previous: neighbour<T>(api, position, -1)?.data ?? null,
    next: neighbour<T>(api, position, 1)?.data ?? null,
  };
}
