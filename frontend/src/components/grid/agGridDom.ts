/**
 * Every name of AG Grid's own DOM that this app relies on, as of AG Grid 37.
 *
 * None of it is a public interface, and a selector that matches nothing fails
 * without a word. So the names are here and nowhere else, each with what goes
 * wrong without it, as a list to check against a browser when the major version
 * changes. Nothing may be imported from the grid here: anything may use this.
 *
 * One element, `SCROLLER`, scrolls both ways. The column header is inside it,
 * stuck to its top, and so are the pinned columns, which are a sticky part of
 * each row. Its own scroll bars are hidden; the grid draws others over it.
 */

/** Gets the room after the last row and keeps its overscroll: without, the bulk bar covers the last rows. */
export const SCROLLER = ".ag-grid-viewport";
/** The height the vertical scroll bar stands for: without the same room, dragging it never reaches the end. */
export const SCROLL_BAR_CONTENT = ".ag-body-vertical-scroll-container";
/** As tall as all rows, with `rowTop` 0 at its top: without it there are no pinned group headers. */
export const ROWS_LAYER = ".ag-grid-scrolling-container";

/** One element per row: without it there is no pointer, no mark of the previewed row, and the thumbnail covers the title. */
export const ROW = ".ag-row";
/** Our group headers: without it, header and pinned bar are seen at once. */
export const FULL_WIDTH_ROW = ".ag-full-width-row";
/** On the row under the mouse: without it, hovering wipes out the mark of the previewed row. */
export const HOVERED_ROW = ".ag-row-hover";
/** The parts of a row (beside each other: pinned, scrolling, pinned) that paint hovering: as `HOVERED_ROW`. */
export const ROW_PARTS = ":is(.ag-grid-pinned-left-cells, .ag-grid-scrolling-cells, .ag-grid-pinned-right-cells)";

/** Without it, the phone's row has the padding and the border of a cell. */
export const CELL = ".ag-cell";
/** On the cell with the grid's focus, whose ring is in `::before`: without it, a click leaves one around the cell. */
export const FOCUSED_CELL = ".ag-cell-focus";
/** Both around what a cell renders: without them the phone's row is only as tall as its text. */
export const CELL_CONTENT = ":is(.ag-cell-wrapper, .ag-cell-value)";

/** The line of headings: without it, the focus ring of a heading goes over the first row. */
export const HEADER = ".ag-header";
/** The cell of a column's heading; `col-id` says which. Without it, the title cannot be made narrower than it stretches. */
export const HEADER_CELL = ".ag-header-cell";
/** The edge of a heading that is dragged: as `HEADER_CELL`. */
export const HEADER_EDGE = ".ag-header-cell-resize";
/** Without it, the headings lose their letter spacing. */
export const HEADER_TEXT = ".ag-header-cell-text";

/** What is clicked when Space is pressed elsewhere in the row: without it, Shift and Space select one row only. */
export const SELECTION_CHECKBOX = ".ag-selection-checkbox input";

/** How the ids of the grid's own columns begin: without it, a click beside a checkbox opens the document. */
export const OWN_COLUMN_PREFIX = "ag-Grid-";

/** What is stuck to the top of the scroller: without it, a pinned group header is behind the column header. */
export const STUCK_HEIGHT = "calc(var(--ag-internal-header-rows-height, 0px) + var(--ag-internal-top-rows-height, 0px))";
/** The scroller without its scroll bar: without it, a pinned group header is as wide as all columns. */
export const VISIBLE_WIDTH = "var(--ag-internal-grid-viewport-width, 100%)";
/** What is left of that beside the pinned columns: without it, the title is as wide as if there were no inbox column. */
export const UNPINNED_WIDTH = `calc(${VISIBLE_WIDTH} - var(--ag-internal-pinned-left-width, 0px) - var(--ag-internal-pinned-right-width, 0px))`;
