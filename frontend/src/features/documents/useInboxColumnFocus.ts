import type { GridApi } from "ag-grid-community";
import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import type { GroupedRow } from "@/components/grid/rowGrouping";
import {
  bringIntoView,
  displayedNode,
  firstDisplayed,
  isDisplayed,
  neighbour,
  positionOf,
  type RowPosition,
} from "@/components/grid/rowNeighbours";
import type { DocumentRow } from "@/types";
import { INBOX_COLUMN } from "./inbox";

interface Press {
  row: RowPosition;
  /** Where to go on: the next button, then the one before. */
  around: readonly RowPosition[];
  byKeyboard: boolean;
}

/**
 * Where the focus goes when the check that was pressed leaves with its row: to the one in the row
 * that takes its place, so that Enter works through the inbox. The browser would drop it on the page.
 * `hasButton` says which rows have a check, `list` is what takes the focus when none is left.
 */
export function useInboxColumnFocus(
  api: GridApi | null,
  list: RefObject<HTMLElement | null>,
  hasButton: (row: DocumentRow) => boolean,
) {
  const pressed = useRef<Press | null>(null);
  const buttonIn = useCallback(
    ({ rowId }: RowPosition) =>
      list.current?.querySelector<HTMLElement>(`[row-id="${rowId}"] [col-id="${INBOX_COLUMN}"] button`) ?? null,
    [list],
  );

  const notePress = useCallback(
    (data: GroupedRow<DocumentRow>, byKeyboard: boolean) => {
      const row = positionOf(data);
      pressed.current = null;
      const beside = (step: 1 | -1) => (api ? neighbour<DocumentRow>(api, row, step, hasButton)?.data : undefined);
      const around = [beside(1), beside(-1)].flatMap((other) => (other ? [positionOf(other)] : []));
      pressed.current = { row, around, byKeyboard };
    },
    [api, hasButton],
  );

  // Whoever moves on while the change is on its way is not called back. Once the row has gone from
  // the grid's model it is the grid that moves the focus: to whatever is in that place now, a header
  // of a group perhaps, or to the cell it knew of last.
  useEffect(() => {
    const onFocusIn = ({ target }: FocusEvent) => {
      const press = pressed.current;
      if (!press || target === buttonIn(press.row)) return;
      if (api && !api.isDestroyed() && isDisplayed(api, press.row)) pressed.current = null;
    };
    document.addEventListener("focusin", onFocusIn);
    return () => document.removeEventListener("focusin", onFocusIn);
  }, [api, buttonIn]);

  const forgetPress = useCallback((id: number) => {
    if (pressed.current?.row.id === id) pressed.current = null;
  }, []);

  const goOn = useCallback(() => {
    const press = pressed.current;
    if (!press) return;
    const grid = api && !api.isDestroyed() ? api : null;
    // Scrolled out of sight, or the column went with its filter: the document is still to be dealt with.
    const still = grid && isDisplayed(grid, press.row) && grid.getRowNode(press.row.rowId)?.data;
    if (still && hasButton(still)) return;
    pressed.current = null;

    const beside =
      grid &&
      press.around
        .map((position) => displayedNode<DocumentRow>(grid, position))
        .find((node) => node?.data && hasButton(node.data));
    const node = beside ?? (grid && firstDisplayed<DocumentRow>(grid, hasButton));
    if (!grid || node?.rowIndex == null || !node.data) {
      list.current?.focus({ preventScroll: true });
      return;
    }
    // Whoever has used the mouse may be scrolling by now.
    if (press.byKeyboard) {
      bringIntoView(grid, node.rowIndex);
      grid.setFocusedCell(node.rowIndex, INBOX_COLUMN);
    }
    buttonIn(positionOf(node.data))?.focus({ preventScroll: true });
  }, [api, hasButton, list, buttonIn]);

  // The row is only on its way out: after this render the page is as it will be.
  const latest = useRef(goOn);
  useLayoutEffect(() => {
    latest.current = goOn;
  });
  const onButtonGone = useCallback((row: GroupedRow<DocumentRow>) => {
    if (pressed.current?.row.id === row.id) queueMicrotask(() => latest.current());
  }, []);

  return { notePress, forgetPress, onButtonGone };
}
