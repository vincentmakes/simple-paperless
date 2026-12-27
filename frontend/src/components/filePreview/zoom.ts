/** Zoom arithmetic of the preview. A scale of 1 is the file's natural size. */

/** The stops of the zoom buttons. */
const STEPS = [
  0.05, 0.1, 0.15, 0.25, 0.33, 0.5, 0.67, 0.8, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5,
] as const;

const MIN_SCALE = 0.25;
const MAX_SCALE = 5;
/** On a very wide screen, "fit" stops at a size that is still comfortable to read. */
const MAX_FIT_WIDTH = 1100;

/** The scale at which the widest page fills the room, or 1 before there is a layout. */
export function fitScale(roomWidth: number, pageWidth: number): number {
  if (roomWidth <= 0 || pageWidth <= 0) return 1;
  return Math.min(roomWidth, MAX_FIT_WIDTH) / pageWidth;
}

export interface ZoomLimits {
  min: number;
  max: number;
}

/** The usual range, widened so that "fit" is always inside it. */
export function zoomLimits(fit: number): ZoomLimits {
  return { min: Math.min(MIN_SCALE, fit), max: Math.max(MAX_SCALE, fit) };
}

export function clampScale(scale: number, { min, max }: ZoomLimits): number {
  return Math.min(max, Math.max(min, scale));
}

/** The next stop above or below, skipping one that would hardly change anything. */
export function stepScale(scale: number, direction: 1 | -1, limits: ZoomLimits): number {
  const next =
    direction === 1
      ? STEPS.find((step) => step > scale * 1.05)
      : STEPS.filter((step) => step < scale / 1.05).at(-1);
  return clampScale(next ?? (direction === 1 ? limits.max : limits.min), limits);
}

/** More canvas pixels per CSS pixel than this cannot be seen. */
const MAX_PIXEL_RATIO = 2.5;
/** iOS Safari refuses a canvas above about 16.7 million pixels. */
const MAX_CANVAS_PIXELS = 16_000_000;
/** Chrome's limit for one side is 16,384. */
const MAX_CANVAS_SIDE = 16_000;

/**
 * Canvas pixels per CSS pixel: the screen's own density, lowered until the
 * canvas is one the browser accepts. A lower ratio only softens the page.
 */
export function backingRatio(width: number, height: number, devicePixelRatio: number): number {
  const device = Math.min(devicePixelRatio > 0 ? devicePixelRatio : 1, MAX_PIXEL_RATIO);
  if (width <= 0 || height <= 0) return device;
  return Math.min(
    device,
    Math.sqrt(MAX_CANVAS_PIXELS / (width * height)),
    MAX_CANVAS_SIDE / Math.max(width, height),
  );
}
