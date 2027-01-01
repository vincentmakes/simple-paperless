import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ROW } from "@/components/grid/agGridDom";
import type { FileOwner } from "@/lib/documentFileUrl";
import ThumbnailPreview, { type ThumbnailPlace } from "./ThumbnailPreview";

const DELAY_MS = 450;

/**
 * Whether pointing at a document brings its thumbnail: not beside an open preview, and not where
 * the pointer cannot hover. The eye has its tooltip instead then, so both have to ask this.
 */
export const hasThumbnails = (shownId: number | null) =>
  shownId === null && window.matchMedia("(hover: hover)").matches;

interface Target {
  document: FileOwner;
  place: ThumbnailPlace;
}

/**
 * Where the thumbnail goes for a mouse at this point: beside it, but from a button below the row.
 * Beside a button it would lie on the title of the same row.
 */
export function placeFor({ target, clientX, clientY }: Pick<MouseEvent, "target" | "clientX" | "clientY">): ThumbnailPlace {
  const button = target instanceof Element ? target.closest("button") : null;
  const row = button?.closest(ROW);
  if (!button || !row) return { rect: new DOMRect(clientX, clientY, 0, 0), below: false };
  const { top, height } = row.getBoundingClientRect();
  const { left, width } = button.getBoundingClientRect();
  return { rect: new DOMRect(left, top, width, height), below: true };
}

/** Shows the first page of the document under the mouse after a moment. */
export function useThumbnailPreview() {
  const [shown, setShown] = useState<Target | null>(null);
  const waiting = useRef<(Target & { timer: number }) | null>(null);
  const cancel = useCallback(() => {
    window.clearTimeout(waiting.current?.timer);
    waiting.current = null;
  }, []);
  const hide = useCallback(() => {
    cancel();
    setShown(null);
  }, [cancel]);
  const show = useCallback(
    (document: FileOwner, place: ThumbnailPlace) => {
      cancel();
      const timer = window.setTimeout(() => {
        const target = waiting.current;
        waiting.current = null;
        if (target) setShown({ document: target.document, place: target.place });
      }, DELAY_MS);
      waiting.current = { document, place, timer };
    },
    [cancel],
  );
  /** The mouse went on within the cell. The wait goes on too; what is shown already stays put. */
  const move = useCallback((place: ThumbnailPlace) => {
    if (waiting.current) waiting.current.place = place;
  }, []);
  // Whoever turns to the keyboard is done with the mouse.
  useEffect(() => {
    window.addEventListener("keydown", hide, true);
    return () => {
      window.removeEventListener("keydown", hide, true);
      cancel();
    };
  }, [hide, cancel]);
  return useMemo(
    () => ({ show, move, hide, preview: shown && <ThumbnailPreview key={shown.document.id} {...shown} /> }),
    [show, move, hide, shown],
  );
}
