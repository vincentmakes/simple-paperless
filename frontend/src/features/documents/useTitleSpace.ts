import type { GridApi } from "ag-grid-community";
import { useCallback, useLayoutEffect, useMemo, useState, type RefObject } from "react";
import { CHECKBOX_COLUMN_WIDTH } from "@/components/grid/GroupHeader";
import type { DocumentPrefs } from "./prefs";
import { TITLE_ROOM, type TitleSpace } from "./useColumns";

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
): TitleSpace & { hold: (title: number, columnWidths: Arrangement["columnWidths"]) => void } {
  const [width, setWidth] = useState<number | null>(null);
  useLayoutEffect(() => {
    // Without the scroll bar, which the grid's own event about its size includes.
    const viewport = api && grid.current?.querySelector(".ag-center-cols-viewport");
    if (!viewport) return;
    const measure = () => setWidth(viewport.clientWidth || null);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    return () => observer.disconnect();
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
      ? Math.max(holding.title, TITLE_ROOM)
      : null;
  const room = width === null ? null : width - (checkboxes ? CHECKBOX_COLUMN_WIDTH : 0);
  return useMemo(() => ({ room, held, hold }), [room, held, hold]);
}
