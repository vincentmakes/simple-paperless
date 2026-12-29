import type { GridApi } from "ag-grid-community";
import { useCallback, useContext, useEffect, useRef } from "react";
import type { GroupedRow } from "@/components/grid/rowGrouping";
import { displayedNode, isDisplayed, neighbour, positionOf, type RowPosition } from "@/components/grid/rowNeighbours";
import { useAppEvent } from "@/hooks/useAppEvent";
import type { DocumentRow } from "@/types";
import { NextDocumentContext, type NextAfter } from "./nextDocumentContext";

interface Place {
  /** The very row, for a document that is in several groups. */
  row: RowPosition;
  /** The one after it when the document was opened. */
  next: RowPosition | null;
  /** The document was changed since: its row may be elsewhere now, or gone. */
  changed: boolean;
}

/** Notes the row a document is opened from. `known`: where to go on from there, if not from the row. */
export type NoteOpened = (row: RowPosition, known?: Pick<Place, "next" | "changed">) => void;

/**
 * Tells the open document what comes after it. The order is that of the grid at the moment it is
 * asked; only after a change to the document itself it is the one from before, since whoever works
 * through a list goes on where they were.
 */
export function useNextDocument(api: GridApi | null): NoteOpened {
  const { provide } = useContext(NextDocumentContext);
  /** The row that was opened, and the one named as the next after it. */
  const places = useRef<Place[]>([]);

  const after = useCallback(
    (row: RowPosition): RowPosition | null => {
      if (!api || api.isDestroyed()) return null;
      const data = neighbour<DocumentRow>(api, row, 1)?.data as GroupedRow<DocumentRow> | undefined;
      return data ? positionOf(data) : null;
    },
    [api],
  );

  const nextAfter = useCallback<NextAfter>(
    (id) => {
      const place = places.current.find(({ row }) => row.id === id);
      if (!place || !api || api.isDestroyed()) return null;
      const moved = place.changed || !isDisplayed(api, place.row);
      if (moved && !place.next) return null;
      const next = moved && place.next && displayedNode(api, place.next) ? place.next : after(place.row);
      // Asked again after a save that failed, the first of the two is still the open one.
      places.current = next ? [place, { row: next, next: after(next), changed: false }] : [place];
      return next?.id ?? null;
    },
    [api, after],
  );
  useEffect(() => provide(nextAfter), [provide, nextAfter]);

  useAppEvent("documentsChanged", ({ ids }) => {
    for (const place of places.current) if (ids?.includes(place.row.id)) place.changed = true;
  });

  return useCallback(
    (row, known) => {
      places.current = [{ row, ...(known ?? { next: after(row), changed: false }) }];
    },
    [after],
  );
}
