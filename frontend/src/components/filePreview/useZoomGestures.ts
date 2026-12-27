import { useEffect, useRef, type RefObject } from "react";

/** A point inside the scroll box, in CSS pixels from its top left corner. */
export interface FocalPoint {
  x: number;
  y: number;
}

interface GestureOptions {
  scale: number;
  onZoom: (scale: number, focus: FocalPoint) => void;
}

/**
 * Pinch on a touch screen, and pinch on a trackpad or Ctrl + wheel (which the
 * browser reports as the same event). Zooms the file instead of the whole app.
 */
export function useZoomGestures(
  box: RefObject<HTMLElement | null>,
  options: GestureOptions,
): void {
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    let pinch: { distance: number; scale: number } | null = null;

    const toBox = (clientX: number, clientY: number): FocalPoint => {
      const { left, top } = element.getBoundingClientRect();
      return { x: clientX - left, y: clientY - top };
    };
    const measure = ({ touches: [a, b] }: TouchEvent) => ({
      distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
      focus: toBox((a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2),
    });

    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      const { scale, onZoom } = latest.current;
      // A mouse wheel moves in steps of 100, a trackpad in single pixels.
      const delta = Math.max(-25, Math.min(25, event.deltaY));
      onZoom(scale * Math.exp(-delta / 100), toBox(event.clientX, event.clientY));
    };
    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 2) return;
      pinch = { distance: measure(event).distance, scale: latest.current.scale };
    };
    const onTouchMove = (event: TouchEvent) => {
      if (!pinch || event.touches.length !== 2) return;
      event.preventDefault();
      const { distance, focus } = measure(event);
      latest.current.onZoom((pinch.scale * distance) / Math.max(pinch.distance, 1), focus);
    };
    const onTouchEnd = (event: TouchEvent) => {
      if (event.touches.length < 2) pinch = null;
    };

    // React attaches these as passive listeners, which cannot prevent anything.
    element.addEventListener("wheel", onWheel, { passive: false });
    element.addEventListener("touchstart", onTouchStart, { passive: true });
    element.addEventListener("touchmove", onTouchMove, { passive: false });
    element.addEventListener("touchend", onTouchEnd);
    element.addEventListener("touchcancel", onTouchEnd);
    return () => {
      element.removeEventListener("wheel", onWheel);
      element.removeEventListener("touchstart", onTouchStart);
      element.removeEventListener("touchmove", onTouchMove);
      element.removeEventListener("touchend", onTouchEnd);
      element.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [box]);
}
