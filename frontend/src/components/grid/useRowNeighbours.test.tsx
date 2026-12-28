import { act, renderHook } from "@testing-library/react";
import type { GridApi } from "ag-grid-community";
import { useRowNeighbours } from "./useRowNeighbours";

/** A plain list of ids, as the grid shows it. */
function grid(ids: number[]) {
  let update = () => {};
  const nodes = () => ids.map((id, rowIndex) => ({ data: { id }, rowIndex }));
  const api = {
    isDestroyed: () => false,
    addEventListener: (_: string, listener: () => void) => (update = listener),
    removeEventListener: () => {},
    getRowNode: (rowId: string) => nodes().find(({ data }) => String(data.id) === rowId),
    getDisplayedRowAtIndex: (i: number) => nodes()[i],
    getDisplayedRowCount: () => ids.length,
  } as unknown as GridApi;
  return {
    api,
    show: (next: number[]) =>
      act(() => {
        ids = next;
        update();
      }),
  };
}

it("keeps the neighbours of a row that has just left the list", () => {
  const { api, show } = grid([1, 2, 3, 4]);
  const { result, rerender } = renderHook(
    ({ id }) => {
      const { previous, next } = useRowNeighbours<{ id: number }>(api, { id, rowId: String(id) });
      return [previous?.id, next?.id];
    },
    { initialProps: { id: 2 } },
  );
  expect(result.current).toEqual([1, 3]);
  show([1, 3, 4]);
  expect(result.current).toEqual([1, 3]);
  // Not one that is gone as well.
  show([1, 4]);
  expect(result.current).toEqual([1, undefined]);
  rerender({ id: 4 });
  expect(result.current).toEqual([1, undefined]);
  show([1]);
  expect(result.current).toEqual([1, undefined]);
  show([]);
  expect(result.current).toEqual([undefined, undefined]);
});
