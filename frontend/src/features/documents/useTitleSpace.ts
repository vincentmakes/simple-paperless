import type { GridApi } from "ag-grid-community";
import { useCallback, useLayoutEffect, useMemo, useState, type PointerEvent, type RefObject } from "react";
import { HEADER_CELL, HEADER_EDGE, SCROLLER, UNPINNED_WIDTH } from "@/components/grid/agGridDom";
import { CHECKBOX_COLUMN_WIDTH } from "@/components/grid/GroupHeader";
import type { DocumentPrefs } from "./prefs";
import type { TitleSpace } from "./useColumns";

const TITLE_EDGE = `${HEADER_CELL}[col-id="title"] ${HEADER_EDGE}`;

type Arrangement = Pick<DocumentPrefs, "columnOrder" | "columnWidths" | "hiddenColumns">;

/**
 * How much room the title may take while it has no width of its own.
 *
 * After another column was resized, the title stays as it is until something else changes: the
 * window, the order, which columns there are, or a reset. If it filled the grid at once, every
 * column after it would jump away from under the mouse as the button is let go.
 */
export function useTitleSpace(
  grid: RefObject<HTMLElement | null>,
  api: GridApi | null,
  { columnOrder, columnWidths, hiddenColumns }: Arrangement,
  checkboxes: boolean,
): TitleSpace & {
  hold: (title: number, columnWidths: Arrangement["columnWidths"]) => void;
  onPointerDown: (event: PointerEvent) => void;
} {
  const [width, setWidth] = useState<number | null>(null);
  useLayoutEffect(() => {
    const scroller = api && grid.current?.querySelector(SCROLLER);
    if (!scroller) return;
    // The grid has no element that leaves out both the scroll bar and the pinned columns, and no event
    // for when one of them comes or goes. So there is one of ours, which takes the grid's own numbers.
    const room = document.createElement("div");
    room.style.cssText = `position:absolute;height:0;visibility:hidden;width:${UNPINNED_WIDTH};`;
    scroller.appendChild(room);
    const measure = () => setWidth(room.clientWidth || null);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(room);
    return () => {
      observer.disconnect();
      room.remove();
    };
  }, [api, grid]);

  const [holding, setHolding] = useState<(Arrangement & { title: number; width: number | null }) | null>(null);
  const hold = useCallback(
    (title: number, widths: Arrangement["columnWidths"]) =>
      setHolding({ title, width, columnOrder, hiddenColumns, columnWidths: widths }),
    [width, columnOrder, hiddenColumns],
  );
  const held =
    holding?.width === width &&
    holding.columnOrder === columnOrder &&
    holding.hiddenColumns === hiddenColumns &&
    holding.columnWidths === columnWidths
      ? holding.title
      : null;

  // Until the next press, not until this one ends: the grid takes the new width after that.
  const [grabbed, setGrabbed] = useState(false);
  const onPointerDown = useCallback(
    ({ target }: PointerEvent) => setGrabbed(target instanceof Element && target.closest(TITLE_EDGE) !== null),
    [],
  );
  const room = width === null ? null : width - (checkboxes ? CHECKBOX_COLUMN_WIDTH : 0);
  return useMemo(() => ({ room, held, grabbed, hold, onPointerDown }), [room, held, grabbed, hold, onPointerDown]);
}
