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
      const { previous, next } = useRowNeighbours<{ id: number }>(api, { id, rowId: String(id) }, false);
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

it("goes on from the old place of a row that an edit has moved, until another row is shown", () => {
  const { api, show } = grid([1, 2, 3, 4, 5]);
  const { result, rerender } = renderHook(
    ({ id, edited }) => {
      const { previous, next } = useRowNeighbours<{ id: number }>(api, { id, rowId: String(id) }, edited);
      return [previous?.id, next?.id];
    },
    { initialProps: { id: 3, edited: false } },
  );
  rerender({ id: 3, edited: true });
  show([1, 2, 4, 5, 3]);
  expect(result.current).toEqual([2, 4]);
  // Also after a second edit.
  show([3, 1, 2, 4, 5]);
  expect(result.current).toEqual([2, 4]);
  rerender({ id: 4, edited: false });
  expect(result.current).toEqual([2, 5]);
  rerender({ id: 3, edited: false });
  expect(result.current).toEqual([undefined, 1]);
});

it("still follows the list around an edited row that has not moved", () => {
  const { api, show } = grid([1, 2, 3, 4]);
  const { result, rerender } = renderHook(
    ({ edited }) => {
      const { previous, next } = useRowNeighbours<{ id: number }>(api, { id: 2, rowId: "2" }, edited);
      return [previous?.id, next?.id];
    },
    { initialProps: { edited: false } },
  );
  rerender({ edited: true });
  // The next one was deleted.
  show([1, 2, 4]);
  expect(result.current).toEqual([1, 4]);
  show([1, 4, 2]);
  expect(result.current).toEqual([1, 4]);
});

it("follows a row that the order of the list has moved", () => {
  const { api, show } = grid([1, 2, 3]);
  const { result } = renderHook(() => {
    const { previous, next } = useRowNeighbours<{ id: number }>(api, { id: 2, rowId: "2" }, false);
    return [previous?.id, next?.id];
  });
  show([1, 3, 2]);
  expect(result.current).toEqual([3, undefined]);
});
