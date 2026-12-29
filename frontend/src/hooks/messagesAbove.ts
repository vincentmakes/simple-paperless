/** The space a bar at the lower edge of the window needs, while there is one. */
const ROOM = "--sp-room-below-messages";
const GAP = 8;

/** The `bottom` of a message on the page: above such a bar, `otherwise` without one. */
export const aboveBar = (otherwise: string) => `var(${ROOM}, ${otherwise})`;

/**
 * As the `ref` of a bar at the lower edge: while it is there, messages appear above it instead of on
 * top of it. Measured, because the bar's height and what is below it differ between phone and desktop.
 */
export function messagesAbove(bar: HTMLElement | null) {
  if (!bar) return;
  const { style } = document.documentElement;
  const measure = () => {
    const { top } = bar.getBoundingClientRect();
    style.setProperty(ROOM, `${Math.ceil(window.innerHeight - top) + GAP}px`);
  };
  measure();
  const observer = new ResizeObserver(measure);
  observer.observe(bar);
  return () => {
    observer.disconnect();
    style.removeProperty(ROOM);
  };
}
