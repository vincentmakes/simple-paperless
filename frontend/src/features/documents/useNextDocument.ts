import type { GridApi } from "ag-grid-community";
import { useCallback, useContext, useEffect, useRef } from "react";
import {
  displayedNode,
  firstDisplayed,
  isDisplayed,
  neighbour,
  positionOf,
  type RowPosition,
} from "@/components/grid/rowNeighbours";
import { useAppEvent } from "@/hooks/useAppEvent";
import { useInboxTagIds } from "@/hooks/useTagTree";
import { isInInbox } from "@/lib/tagTree";
import type { DocumentRow } from "@/types";
import { NextDocumentContext, type NextAfter } from "./nextDocumentContext";

interface Place {
  /** The very row, for a document that is in several groups. */
  row: RowPosition;
  /** Where to go on once the row is no guide any more: what came after it when it was opened. */
  next: RowPosition | null;
  /** The document was changed since: its row may be elsewhere now, or gone. */
  changed: boolean;
  /**
   * The documents this one was reached through. Each has just left the inbox, but its row says so
   * only once the list has heard of it, and the way back to the top would lead to it again.
   */
  through: readonly number[];
}

/** Notes the row a document is opened from. `known`: where to go on from there, if not from the row. */
export type NoteOpened = (row: RowPosition, known?: Pick<Place, "next" | "changed">) => void;

type Wanted = (row: DocumentRow) => boolean;

/** The first wanted row after the place of a document, as far as that can still be told. */
function following(api: GridApi, place: Place, wanted: Wanted) {
  if (place.changed || !isDisplayed(api, place.row)) {
    if (!place.next) return null;
    const next = displayedNode<DocumentRow>(api, place.next);
    // It may have left the inbox meanwhile, or never have been wanted: go on from there then.
    if (next?.data) return wanted(next.data) ? next : neighbour(api, place.next, 1, wanted);
  }
  return neighbour(api, place.row, 1, wanted);
}

/**
 * Tells the open document which one of the inbox comes after it: the next one below its row that the
 * user may change, or else the first such one of the list. The order is that of the grid at the moment it is asked; only after a change
 * to the document itself it is the one from before, since whoever works through a list goes on where
 * they were. `open`: a document is open over the list.
 */
export function useNextDocument(api: GridApi | null, open: boolean): NoteOpened {
  const { provide } = useContext(NextDocumentContext);
  const inboxTagIds = useInboxTagIds();
  /** The row that was opened, and the one named as the next after it. */
  const places = useRef<Place[]>([]);
  // A run ends with the way back to the list. The browser's Forward would find what was true in it:
  // a document that has come back to the inbox since would be passed over. A new place is noted
  // before its document opens, and one document replaces another without closing: both stay.
  useEffect(() => {
    if (!open) places.current = [];
  }, [open]);

  /**
   * In the inbox, by its row, and none of these: the open document has its inbox tag until it is
   * asked. One the user may not change has no button to go on with, and the run would end on it.
   */
  const eligibleWithout = useCallback(
    (ids: readonly number[]): Wanted =>
      (row) => row.user_can_change && !ids.includes(row.id) && isInInbox(row.tags, inboxTagIds),
    [inboxTagIds],
  );

  const placeOf = useCallback(
    (row: RowPosition, through: readonly number[]): Place => {
      const next =
        api && !api.isDestroyed()
          ? neighbour<DocumentRow>(api, row, 1, eligibleWithout(through))?.data
          : undefined;
      return { row, next: next ? positionOf(next) : null, changed: false, through };
    },
    [api, eligibleWithout],
  );

  const nextAfter = useCallback<NextAfter>(
    (id) => {
      if (!api || api.isDestroyed()) return null;
      const place = places.current.find(({ row }) => row.id === id);
      const through = [...(place?.through ?? []), id];
      const wanted = eligibleWithout(through);
      const next = ((place && following(api, place, wanted)) ?? firstDisplayed(api, wanted))?.data;
      // Asked again after a request that failed, the first of the two is still the open one.
      places.current = [
        ...(place ? [place] : []),
        ...(next ? [placeOf(positionOf(next), through)] : []),
      ];
      return next?.id ?? null;
    },
    [api, eligibleWithout, placeOf],
  );
  useEffect(() => provide(nextAfter), [provide, nextAfter]);

  useAppEvent("documentsChanged", ({ ids }) => {
    for (const place of places.current) if (ids?.includes(place.row.id)) place.changed = true;
  });

  return useCallback(
    (row, known) => {
      places.current = [{ ...placeOf(row, []), ...known }];
    },
    [placeOf],
  );
}
