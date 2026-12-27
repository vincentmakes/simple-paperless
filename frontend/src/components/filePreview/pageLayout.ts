/** Where the pages of a file sit in the scrolling column, without touching the DOM. */

export interface PageSize {
  /** CSS pixels at a scale of 1. */
  width: number;
  height: number;
}

export interface PageLayout {
  scale: number;
  pages: readonly { top: number; width: number; height: number }[];
  /** The widest page. */
  width: number;
  /** All pages with the gaps around them. */
  height: number;
}

/** Stack the pages with `gap` before, between and after them. */
export function layoutPages(sizes: readonly PageSize[], scale: number, gap: number): PageLayout {
  let top = gap;
  let widest = 0;
  const pages = sizes.map((size) => {
    const width = Math.round(size.width * scale);
    const height = Math.round(size.height * scale);
    const page = { top, width, height };
    top += height + gap;
    widest = Math.max(widest, width);
    return page;
  });
  return { scale, pages, width: widest, height: top };
}

/** The page at a height in the column. A gap belongs to the page above it. */
export function pageAt({ pages }: PageLayout, y: number): number {
  let index = 0;
  while (index + 1 < pages.length && pages[index + 1].top <= y) index += 1;
  return index;
}

export interface PageWindow {
  /** The page being read: the one at the upper third of the view. */
  current: number;
  /** First and last page to keep drawn; every other one is released. */
  first: number;
  last: number;
}

/** Which pages to draw for a scroll position: those in view, plus one view above and below. */
export function pageWindow(layout: PageLayout, scrollTop: number, viewHeight: number): PageWindow {
  const atEnd = scrollTop > 0 && scrollTop + viewHeight >= layout.height - 1;
  return {
    current: atEnd ? layout.pages.length - 1 : pageAt(layout, scrollTop + viewHeight / 3),
    first: pageAt(layout, scrollTop - viewHeight),
    last: pageAt(layout, scrollTop + 2 * viewHeight),
  };
}

/** A place in the file that keeps its meaning when the layout changes. */
export interface Anchor {
  page: number;
  /** 0 at the top of the page, 1 at its bottom; outside that in the gap. */
  fraction: number;
}

export function anchorAt(layout: PageLayout, y: number): Anchor {
  const page = pageAt(layout, y);
  const box = layout.pages[page];
  return { page, fraction: box ? (y - box.top) / Math.max(box.height, 1) : 0 };
}

export function offsetOf(layout: PageLayout, { page, fraction }: Anchor): number {
  const box = layout.pages[page];
  return box ? box.top + fraction * box.height : 0;
}
