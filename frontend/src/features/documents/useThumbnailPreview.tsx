import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ThumbnailPreview, { type ThumbnailPreviewProps } from "./ThumbnailPreview";

const DELAY_MS = 450;

/** Shows the first page of the document under the mouse after a moment. */
export function useThumbnailPreview() {
  const [target, setTarget] = useState<ThumbnailPreviewProps | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const hide = useCallback(() => {
    window.clearTimeout(timer.current);
    setTarget(null);
  }, []);
  const show = useCallback((id: number, x: number, y: number) => {
    if (!window.matchMedia("(hover: hover)").matches) return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setTarget({ id, x, y }), DELAY_MS);
  }, []);
  // Whoever turns to the keyboard is done with the mouse.
  useEffect(() => {
    window.addEventListener("keydown", hide, true);
    return () => {
      window.removeEventListener("keydown", hide, true);
      window.clearTimeout(timer.current);
    };
  }, [hide]);
  return useMemo(
    () => ({ show, hide, preview: target && <ThumbnailPreview key={target.id} {...target} /> }),
    [show, hide, target],
  );
}

