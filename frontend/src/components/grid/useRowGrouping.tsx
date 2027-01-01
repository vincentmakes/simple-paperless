import type {
  CellClickedEvent,
  CellDoubleClickedEvent,
  CellKeyDownEvent,
  FullWidthCellKeyDownEvent,
  GetRowIdParams,
  GridApi,
  GridReadyEvent,
  IRowNode,
  IsFullWidthRowParams,
  PostSortRowsParams,
  RowHeightParams,
  SelectionChangedEvent,
} from "ag-grid-community";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { FULL_WIDTH_ROW, OWN_COLUMN_PREFIX, ROW, SELECTION_CHECKBOX } from "./agGridDom";
import { CHECKBOX_COLUMN_WIDTH, GroupHeaderRow } from "./GroupHeader";
import type { GroupHeaderActions } from "./groupHeaderContext";
import {
  allGroupKeys,
  buildGroupedRows,
  glueGroups,
  gridRowId,
  type GroupAxis,
  type GroupedRow,
} from "./rowGrouping";
import {
  checkState,
  isUserSelection,
  mirrorSelection,
  selectionFromNodes,
  type SelectionStore,
} from "./selection";
import SelectAllHeader from "./SelectAllHeader";
import StickyGroupBars, { STICKY_RANGE_CLASS } from "./StickyGroupBars";

/** How a row was activated. A double click comes after its two clicks. */
export type Activation = "click" | "doubleClick" | "enter";

export interface RowGroupingOptions<T extends { id: number }> {
  rows: readonly T[];
  /** `null`: not grouped. Must be memoised, like `rows` and `collapsed`. */
  axis: GroupAxis<T> | null;
  /** Keys of the collapsed groups; the caller owns and stores them. */
  collapsed: ReadonlySet<string>;
  onCollapsedChange: (collapsed: Set<string>) => void;
  /** `null`: rows cannot be selected. */
  selection: SelectionStore | null;
  /** Show a checkbox column. Default true. */
  checkboxes?: boolean;
  /** Give group headers a "select all" checkbox. Default true. */
  groupCheckboxes?: boolean;
  /** Must be stable. Default: every row. */
  isSelectable?: (row: T) => boolean;
  headerHeight: number;
  rowHeight: number | ((row: T) => number);
  /** A row was clicked or double-clicked, or Enter pressed on it. */
  onActivate: (row: GroupedRow<T>, how: Activation) => void;
  /** The keyboard moved the focus to a cell of this row. The mouse does not count. */
  onKeyboardFocus?: (row: GroupedRow<T>) => void;
}

/**
 * The pinned bar covers the header row it belongs to, pixel for pixel, so the
 * row need not paint: seeing both for a frame would look like a double header.
 * It stays focusable and readable, and shows itself while the keyboard is in it:
 * with its border it is a pixel off, and after a click there is no ring to show.
 *
 * It is above the bar all the same, so that a click on it reaches the row: that
 * gives it the focus, and the arrow keys go on from there. The bar gets the
 * clicks once it has left the row.
 */
const sx = {
  position: "relative",
  [`&:has(.${STICKY_RANGE_CLASS}) ${FULL_WIDTH_ROW}:not(:focus-visible, :has(:focus-visible))`]: { opacity: 0 },
  [`& ${FULL_WIDTH_ROW}`]: { zIndex: 4 },
} as const;

const isOwnColumn = (colId: string) => colId.startsWith(OWN_COLUMN_PREFIX);
const selectEveryRow = () => true;

const MOVES_FOCUS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"]);

/**
 * A click or key on a control inside a cell is that control's. It cannot keep
 * the event to itself: the grid listens below the point where React does.
 */
const isOnControl = (event: Event | null | undefined) =>
  event?.target instanceof Element && event.target.closest("button, a, input") !== null;

/**
 * The checkbox in the row of a cell, or `null` while it is scrolled out of sight sideways.
 * Clicking it, and not the store, keeps what Shift and the grid's memory of the last row do.
 */
const checkboxBeside = ({ target }: Event) =>
  target instanceof Element ? (target.closest(ROW)?.querySelector<HTMLElement>(SELECTION_CHECKBOX) ?? null) : null;

/**
 * Grouping, selection and row activation for an AG Grid Community instance:
 *
 *   const grouping = useRowGrouping({ rows, axis, collapsed, … });
 *   <GroupHeaderContext.Provider value={grouping.headerActions}>
 *     <Box sx={grouping.sx}>
 *       <AgGridReact {...grouping.gridProps} columnDefs={…} />
 *       {grouping.stickyBars}
 *     </Box>
 *   </GroupHeaderContext.Provider>
 */
export function useRowGrouping<T extends { id: number }>(options: RowGroupingOptions<T>) {
  const { rows, axis, collapsed, selection } = options;
  const { checkboxes = true, groupCheckboxes = true, isSelectable = selectEveryRow } = options;
  const [api, setApi] = useState<GridApi | null>(null);

  // The grid calls back while it applies new props, which is before effects of
  // this component but after its layout effects.
  const latest = useRef(options);
  useLayoutEffect(() => {
    latest.current = options;
  });

  const rowData = useMemo(
    () => buildGroupedRows(rows, axis, collapsed, isSelectable),
    [rows, axis, collapsed, isSelectable],
  );
  const groups = useMemo(() => rowData.flatMap((r) => (r.__group ? [r.__group] : [])), [rowData]);
  const selectableIds = useMemo(
    () => (selection ? rows.filter(isSelectable).map((row) => row.id) : []),
    [rows, selection, isSelectable],
  );

  const toggleGroup = useCallback((key: string) => {
    const next = new Set(latest.current.collapsed);
    if (!next.delete(key)) next.add(key);
    latest.current.onCollapsedChange(next);
  }, []);

  const headerActions = useMemo<GroupHeaderActions>(
    () => ({ toggleGroup, selection: groupCheckboxes ? selection : null, selectableIds }),
    [toggleGroup, selection, groupCheckboxes, selectableIds],
  );

  // Rows the grid has just been given start out unticked.
  useEffect(() => {
    if (!api || !selection) return;
    const mirror = () => {
      if (!api.isDestroyed()) mirrorSelection(api, selection.get());
    };
    mirror();
    return selection.subscribe(mirror);
  }, [api, selection, rowData]);

  const gridProps = useMemo(() => {
    const activate = (row: GroupedRow<T> | undefined, how: Activation) => {
      if (row && !row.__group) latest.current.onActivate(row, how);
    };
    // The grid has already moved the focus when it reports the key.
    const reportFocus = (api: GridApi) => {
      const cell = api.getFocusedCell();
      const row = cell && api.getDisplayedRowAtIndex(cell.rowIndex)?.data;
      if (row && !row.__group) latest.current.onKeyboardFocus?.(row);
    };
    return {
      getRowId: ({ data }: GetRowIdParams<GroupedRow<T>>) => gridRowId(data),
      isFullWidthRow: ({ rowNode }: IsFullWidthRowParams) => !!rowNode.data?.__group,
      fullWidthCellRenderer: GroupHeaderRow,
      getRowHeight: ({ data }: RowHeightParams<GroupedRow<T>>) => {
        const { headerHeight, rowHeight } = latest.current;
        if (data?.__group) return headerHeight;
        return typeof rowHeight === "function" ? data && rowHeight(data) : rowHeight;
      },
      postSortRows: ({ nodes }: PostSortRowsParams<GroupedRow<T>>) => {
        if (latest.current.axis) glueGroups(nodes);
      },
      onGridReady: (event: GridReadyEvent) => setApi(event.api),
      onGridPreDestroyed: () => setApi(null),
      onSelectionChanged: ({ api, source }: SelectionChangedEvent) => {
        const store = latest.current.selection;
        if (!store || !isUserSelection(source)) return;
        const nodes: IRowNode[] = [];
        api.forEachNode((node) => nodes.push(node));
        store.set(selectionFromNodes(nodes, store.get()));
      },
      onCellClicked: ({ column, node, data, event }: CellClickedEvent<GroupedRow<T>>) => {
        const own = isOwnColumn(column.getColId());
        if (!own && isOnControl(event)) return;
        // Beside the checkbox is a near miss, not a wish to open the row.
        if (!own) activate(data, "click");
        else if (node.selectable) latest.current.selection?.toggle([data!.id], !node.isSelected());
      },
      onCellDoubleClicked: ({ column, data, event }: CellDoubleClickedEvent<GroupedRow<T>>) => {
        if (!isOwnColumn(column.getColId()) && !isOnControl(event)) activate(data, "doubleClick");
      },
      onCellKeyDown: (cell: CellKeyDownEvent | FullWidthCellKeyDownEvent) => {
        const { api, node, data, event } = cell;
        if (!(event instanceof KeyboardEvent)) return;
        if (MOVES_FOCUS.has(event.key)) {
          reportFocus(api);
          return;
        }
        // A key pressed on a control is that control's.
        if (isOnControl(event)) return;
        const info = (data as GroupedRow<T> | undefined)?.__group;
        if (!info) {
          if (event.key === "Enter") activate(data, "enter");
          // In the checkbox column the grid does this. Elsewhere Space is the same as a click to it, and
          // a click does not select here.
          else if (event.key === " " && !event.repeat && node.selectable && "column" in cell && !isOwnColumn(cell.column.getColId())) {
            const { shiftKey, ctrlKey, metaKey } = event;
            const box = checkboxBeside(event);
            if (box) box.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, shiftKey, ctrlKey, metaKey }));
            else latest.current.selection?.toggle([data!.id], !node.isSelected());
          }
          return;
        }
        const { selection: store } = latest.current;
        if (event.key === "Enter") toggleGroup(info.key);
        else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          // As in a tree: left closes, right opens, and neither does the opposite.
          if (info.collapsed === (event.key === "ArrowRight")) toggleGroup(info.key);
        } else if (event.key === " " && store) {
          event.preventDefault();
          store.toggle(info.selectableIds, checkState(info.selectableIds, store.get()) !== "all");
        }
      },
    };
  }, [toggleGroup]);

  const selectable = selection !== null;
  const selectionProps = useMemo(
    () => ({
      rowSelection: selectable
        ? ({
            mode: "multiRow",
            checkboxes,
            headerCheckbox: false,
            enableClickSelection: false,
            isRowSelectable: ({ data }: IRowNode<GroupedRow<T>>) =>
              !!data && !data.__group && isSelectable(data),
          } as const)
        : undefined,
      selectionColumnDef: {
        width: CHECKBOX_COLUMN_WIDTH,
        headerComponent: SelectAllHeader,
        resizable: false,
        sortable: false,
      },
    }),
    [selectable, checkboxes, isSelectable],
  );

  return {
    /** The grid's api, once it is ready. */
    api,
    gridProps: { ...gridProps, ...selectionProps, rowData },
    headerActions,
    sx,
    stickyBars: api && axis ? <StickyGroupBars api={api} groups={groups} /> : null,
    expandAll: useCallback(() => latest.current.onCollapsedChange(new Set()), []),
    collapseAll: useCallback(
      () => latest.current.onCollapsedChange(new Set(allGroupKeys(rows, axis))),
      [rows, axis],
    ),
  };
}
