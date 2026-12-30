import Box from "@mui/material/Box";
import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import PreviewToolbar, { type ToolbarRotation } from "./PreviewToolbar";
import {
  anchorAt,
  layoutPages,
  offsetOf,
  pageWindow,
  type PageLayout,
  type PageSize,
  type PageWindow,
} from "./pageLayout";
import { useZoomGestures, type FocalPoint } from "./useZoomGestures";
import { clampScale, fitScale, stepScale, zoomLimits } from "./zoom";

export interface ZoomViewportProps {
  /** Names the scrolling region. */
  label: string;
  /** Natural sizes. A changed size keeps the reader's place. */
  pages: readonly PageSize[];
  /** The content of a page's box. Only called for pages near the view. */
  renderPage: (index: number, scale: number) => ReactNode;
  showPageNumber?: boolean;
  rotation?: ToolbarRotation;
}

/** Around and between the pages. */
const GAP = 16;
const GAP_NARROW = 8;
const NARROW = 600;
/** Lets the last lines scroll clear of the toolbar. */
const TOOLBAR_ROOM = 64;

/**
 * Pages in a scrolling column, zoomed by buttons, keys, wheel and pinch.
 * Everything but the pages near the view is left out of the DOM.
 */
export default function ZoomViewport({
  label,
  pages,
  renderPage,
  showPageNumber = false,
  rotation,
}: ZoomViewportProps) {
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ width: 0, height: 0 });
  const [zoom, setZoom] = useState<number | "fit">("fit");

  const gap = room.width < NARROW ? GAP_NARROW : GAP;
  const widest = useMemo(() => pages.reduce((max, page) => Math.max(max, page.width), 0), [pages]);
  const fit = fitScale(room.width - 2 * gap, widest);
  const limits = zoomLimits(fit);
  const scale = zoom === "fit" ? fit : clampScale(zoom, limits);
  const layout = useMemo(() => layoutPages(pages, scale, gap), [pages, scale, gap]);
  const contentWidth = Math.max(layout.width + 2 * gap, room.width);

  const [view, setView] = useState<PageWindow>({ current: 0, first: 0, last: 0 });
  const scroll = useRef({ top: 0, left: 0 });
  const updateView = useCallback(() => {
    const next = pageWindow(layout, scroll.current.top, room.height);
    setView((shown) =>
      shown.current === next.current && shown.first === next.first && shown.last === next.last
        ? shown
        : next,
    );
  }, [layout, room.height]);

  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () => setRoom({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Another scale, or a page turning out to have another size, moves everything
  // below it: keep what is under the pointer (or at the top edge) in its place.
  const focus = useRef<FocalPoint | null>(null);
  const shown = useRef<{ layout: PageLayout; contentWidth: number } | null>(null);
  useLayoutEffect(() => {
    const element = box.current;
    const before = shown.current;
    shown.current = { layout, contentWidth };
    if (element && before && before.layout !== layout) {
      const { x, y } = focus.current ?? { x: room.width / 2, y: 0 };
      const { top, left } = scroll.current;
      const fromCentre = (left + x - before.contentWidth / 2) / before.layout.scale;
      if (top > 0 || y > 0) {
        element.scrollTop = offsetOf(layout, anchorAt(before.layout, top + y)) - y;
      }
      element.scrollLeft = fromCentre * layout.scale + contentWidth / 2 - x;
      scroll.current = { top: element.scrollTop, left: element.scrollLeft };
    }
    focus.current = null;
    updateView();
  }, [layout, contentWidth, room.width, updateView]);

  const zoomTo = (next: number | "fit", at: FocalPoint | null = null) => {
    focus.current = at;
    setZoom(next === "fit" ? next : clampScale(next, limits));
  };
  const zoomIn = () => zoomTo(stepScale(scale, 1, limits));
  const zoomOut = () => zoomTo(stepScale(scale, -1, limits));
  useZoomGestures(box, { scale, onZoom: zoomTo });

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const action = { "+": zoomIn, "=": zoomIn, "-": zoomOut, "0": () => zoomTo("fit") }[event.key];
    if (!action) return;
    event.preventDefault();
    action();
  };

  return (
    <Box sx={{ position: "relative", height: "100%", minHeight: 0 }}>
      <Box
        ref={box}
        role="region"
        aria-label={label}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onScroll={(event) => {
          const { scrollTop, scrollLeft } = event.currentTarget;
          scroll.current = { top: scrollTop, left: scrollLeft };
          updateView();
        }}
        sx={{
          height: "100%",
          overflow: "auto",
          // The scale follows the width: a scrollbar must not change it.
          scrollbarGutter: "stable both-edges",
          // Two fingers zoom the file, not the app.
          touchAction: "pan-x pan-y",
          overscrollBehavior: "contain",
          "&:focus-visible": { outlineOffset: -2 },
        }}
      >
        <Box
          sx={{ position: "relative", overflow: "hidden" }}
          style={{ width: contentWidth, height: layout.height + TOOLBAR_ROOM }}
        >
          {room.width > 0 &&
            layout.pages.slice(view.first, view.last + 1).map((page, offset) => {
              const index = view.first + offset;
              return (
                <Box
                  key={index}
                  data-testid="preview-page-box"
                  sx={{ position: "absolute", boxShadow: 3, borderRadius: 0.5, overflow: "hidden" }}
                  style={{
                    top: page.top,
                    left: Math.round((contentWidth - page.width) / 2),
                    width: page.width,
                    height: page.height,
                  }}
                >
                  {renderPage(index, scale)}
                </Box>
              );
            })}
        </Box>
      </Box>
      <PreviewToolbar
        page={showPageNumber ? { current: view.current + 1, count: pages.length } : undefined}
        scale={scale}
        canZoomIn={scale < limits.max}
        canZoomOut={scale > limits.min}
        fitted={scale === fit}
        onZoomIn={zoomIn}
        onZoomOut={zoomOut}
        onFit={() => zoomTo("fit")}
        rotation={rotation}
      />
    </Box>
  );
}
