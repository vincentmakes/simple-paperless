import Box from "@mui/material/Box";
import type { GridApi } from "ag-grid-community";
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ROWS_LAYER, STUCK_HEIGHT, VISIBLE_WIDTH } from "./agGridDom";
import GroupHeader from "./GroupHeader";
import { GroupHeaderContext } from "./groupHeaderContext";
import { headerRowId, type GroupInfo } from "./rowGrouping";

/** On the wrapper of each bar; `useRowGrouping`'s `sx` looks for it. */
export const STICKY_RANGE_CLASS = "sp-group-range";

interface Range {
  info: GroupInfo;
  top: number;
  /** Height of the whole group, which is how far its bar may stick. */
  span: number;
  height: number;
  rowIndex: number;
}

/** Bars are mounted around the visible part, in steps of this many pixels. */
const STEP = 1500;

function measure(api: GridApi, groups: readonly GroupInfo[]): Range[] {
  const ranges = groups.flatMap((info) => {
    const node = api.getRowNode(headerRowId(info.axis, info.key));
    if (node?.rowTop == null || node.rowIndex == null) return [];
    const { rowTop: top, rowIndex, rowHeight } = node;
    return [{ info, top, rowIndex, height: rowHeight ?? 0, span: rowHeight ?? 0 }];
  });
  ranges.sort((a, b) => a.top - b.top);
  const last = api.getDisplayedRowAtIndex(api.getDisplayedRowCount() - 1);
  const end = last?.rowTop != null ? last.rowTop + (last.rowHeight ?? 0) : null;
  return ranges.map((range, i) => {
    const bottom = ranges[i + 1]?.top ?? end;
    return bottom == null ? range : { ...range, span: bottom - range.top };
  });
}

const sameRanges = (a: readonly Range[], b: readonly Range[]) =>
  a.length === b.length &&
  a.every((range, i) => {
    const other = b[i];
    return (
      range.info === other.info &&
      range.top === other.top &&
      range.span === other.span &&
      range.height === other.height &&
      range.rowIndex === other.rowIndex
    );
  });

/**
 * Keeps the header of the group you are scrolled into at the top of the grid.
 *
 * The grid places rows absolutely, so a row cannot stick by itself. Instead
 * each group gets a bar inside the grid's own layer of rows, in a box exactly
 * as tall as the group, where plain `position: sticky` does the rest: pinning,
 * the next group pushing the bar out, momentum and overscroll, with no scroll
 * handler that could lag behind. One element scrolls both ways and has the
 * column header in it, so a bar sticks below that, and to the left edge as well.
 */
export default function StickyGroupBars({ api, groups }: { api: GridApi; groups: readonly GroupInfo[] }) {
  const probe = useRef<HTMLDivElement>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [ranges, setRanges] = useState<Range[]>([]);
  const [step, setStep] = useState(0);
  const [pinnedKey, setPinnedKey] = useState<string | null>(null);
  const nested = groups.some((group) => group.ancestors);

  useEffect(() => {
    const layer = probe.current?.parentElement?.querySelector(ROWS_LAYER);
    if (!layer) return;
    const element = document.createElement("div");
    // Above the selected rows, which the grid puts at 2, and below the real headers (`useRowGrouping`).
    // The layer is a stacking context of its own, so the column header stays above all of it.
    element.style.cssText = "position:absolute;inset:0;z-index:3;pointer-events:none;";
    layer.appendChild(element);
    setHost(element);
    return () => {
      setHost(null);
      element.remove();
    };
  }, [api]);

  useEffect(() => {
    const update = () => {
      if (api.isDestroyed()) return;
      const next = measure(api, groups);
      setRanges((current) => (sameRanges(current, next) ? current : next));
    };
    const onScroll = () => {
      if (!api.isDestroyed()) setStep(Math.floor(api.getVerticalPixelRange().top / STEP));
    };
    update();
    onScroll();
    api.addEventListener("modelUpdated", update);
    // The grid guesses the height of a row until it comes near, then moves all rows below it.
    // It reports that in no other way than by the rows it draws next.
    api.addEventListener("viewportChanged", update);
    api.addEventListener("bodyScroll", onScroll);
    return () => {
      if (api.isDestroyed()) return;
      api.removeEventListener("modelUpdated", update);
      api.removeEventListener("viewportChanged", update);
      api.removeEventListener("bodyScroll", onScroll);
    };
  }, [api, groups]);

  // Which bar has left its header. Only its text depends on this, so a frame
  // of delay does not show; the position is still the browser's work.
  useEffect(() => {
    if (!nested) return;
    const update = () => {
      if (api.isDestroyed()) return;
      const { top } = api.getVerticalPixelRange();
      const current = ranges.find((r) => r.top < top && top < r.top + r.span);
      setPinnedKey(current?.info.key ?? null);
    };
    update();
    api.addEventListener("bodyScroll", update);
    return () => {
      if (!api.isDestroyed()) api.removeEventListener("bodyScroll", update);
    };
  }, [api, ranges, nested]);

  // Levels mean something in a treegrid only, and the grid calls itself one just
  // for the grouping of its paid edition. It writes its own role again whenever the columns change.
  useEffect(() => {
    const root = nested && probe.current?.parentElement?.querySelector('[role="grid"]');
    if (!root) return;
    const claim = () => {
      if (root.getAttribute("role") !== "treegrid") root.setAttribute("role", "treegrid");
    };
    claim();
    const observer = new MutationObserver(claim);
    observer.observe(root, { attributeFilter: ["role"] });
    return () => {
      observer.disconnect();
      root.setAttribute("role", "grid");
    };
  }, [api, nested]);

  // Collapsing the group you are inside removes rows above you. Bringing its
  // real header to the top first keeps the bar where it is.
  const actions = useContext(GroupHeaderContext);
  const { toggleGroup } = actions;
  const toggleInPlace = useCallback(
    (key: string) => {
      const range = ranges.find((r) => r.info.key === key);
      const scrolledPast = range && range.top < api.getVerticalPixelRange().top;
      if (scrolledPast && !range.info.collapsed) api.ensureIndexVisible(range.rowIndex, "top");
      toggleGroup(key);
    },
    [api, ranges, toggleGroup],
  );
  const pinnedActions = useMemo(
    () => ({ ...actions, toggleGroup: toggleInPlace }),
    [actions, toggleInPlace],
  );

  const near = ranges.filter(
    (r) => r.top < (step + 3) * STEP && r.top + r.span > (step - 1) * STEP,
  );
  return (
    <>
      <div ref={probe} hidden />
      {host &&
        createPortal(
          <GroupHeaderContext.Provider value={pinnedActions}>
            {near.map((r) => (
              <div
                key={r.info.key}
                className={STICKY_RANGE_CLASS}
                style={{ position: "absolute", top: r.top, height: r.span, left: 0, right: 0 }}
              >
                <Box
                  style={{ height: r.height }}
                  // On a layer of its own, or Safari repositions it a frame late.
                  sx={{
                    position: "sticky",
                    top: STUCK_HEIGHT,
                    insetInlineStart: 0,
                    width: VISIBLE_WIDTH,
                    transform: "translateZ(0)",
                    pointerEvents: "auto",
                  }}
                >
                  <GroupHeader info={r.info} pinned breadcrumb={nested && r.info.key === pinnedKey} />
                </Box>
              </div>
            ))}
          </GroupHeaderContext.Provider>,
          host,
        )}
    </>
  );
}
