import type { Locator, Page } from "@playwright/test";
import {
  CELL,
  FULL_WIDTH_ROW,
  HEADER,
  HEADER_CELL,
  HEADER_EDGE,
  ROW,
  ROWS_LAYER,
  SCROLLER,
} from "../src/components/grid/agGridDom";

/**
 * The document list as the browser tests see it. This file alone knows AG Grid's DOM, and takes what it
 * can from the list of names the app itself relies on. Wherever a role and a name find the same thing,
 * a test uses those instead.
 *
 * A row is one element, with its pinned cells in it. Cells that are scrolled out of sight sideways
 * are not in the page; the pinned ones always are.
 */

/** A row that shows a document, and no header of a group. */
const DOCUMENT_ROW = `${ROWS_LAYER} ${ROW}:not(${FULL_WIDTH_ROW})`;
/** What is stuck to the right edge in each row: the inbox column, the only one that is pinned there. */
const PINNED_RIGHT = ".ag-grid-pinned-right-cells";

// --- rows ---

export const documentRows = (page: Page) => page.locator(DOCUMENT_ROW);
/** By the id of the row: that of the document, or `group:document` in a grouped list. */
export const rowOf = (page: Page, id: number | string) => page.locator(`${DOCUMENT_ROW}[row-id="${id}"]`);
export const rowAt = (page: Page, index: number) => page.locator(`${DOCUMENT_ROW}[row-index="${index}"]`);
/** All documents of a group that are drawn, by the key of the group. */
export const rowsIn = (page: Page, group: string) => page.locator(`${DOCUMENT_ROW}[row-id^="${group}:"]`);
/** The rows whose document is in the preview: more than one when it is in several groups. */
export const previewedRows = (page: Page) => page.locator(`${ROW}:has(button[aria-pressed="true"])`);

export const groupHeaders = (page: Page) => page.locator(FULL_WIDTH_ROW);
export const groupHeader = (page: Page, id: string) => page.locator(`${FULL_WIDTH_ROW}[row-id="${id}"]`);
/** By the end of its id, which leaves out what the list is grouped by. */
export const groupHeaderOf = (page: Page, group: string) => page.locator(`${FULL_WIDTH_ROW}[row-id$=":${group}"]`);
export const groupHeaderAt = (page: Page, index: number) => page.locator(`${FULL_WIDTH_ROW}[row-index="${index}"]`);

/** Our own element: the bars that lie over the headers and stay at the top, one for each group nearby. */
export const groupBars = (page: Page) => page.locator(".sp-group-range > *");
/** By the whole name of the group, whether it is open or closed. */
export const groupBarOf = (page: Page, name: string) =>
  page.locator(`.sp-group-range:has([aria-label="Collapse ${name}"], [aria-label="Expand ${name}"]) > *`);

/** The ids of rows from the top of the list down: the grid does not keep the elements in this order. */
export const idsInOrder = (rows: Locator): Promise<string[]> =>
  rows.evaluateAll((nodes) =>
    nodes
      .sort((a, b) => Number(a.getAttribute("row-index")) - Number(b.getAttribute("row-index")))
      .map((node) => node.getAttribute("row-id")!),
  );

// --- cells ---

export const cellOf = (row: Locator, column: string) => row.locator(`[col-id="${column}"]`);
export const cellsOf = (row: Locator) => row.locator(CELL);
/** The part of a document's row that stays at the right edge, as high as the row. */
export const inboxCell = (page: Page, id: number | string) => rowOf(page, id).locator(PINNED_RIGHT);
/** Whether the focus is on a cell itself, and not on a control in it. */
export const focusIsOnCell = (page: Page) =>
  page.evaluate((cell) => document.activeElement?.matches(cell) ?? false, CELL);

// --- column headers ---

export const headerRow = (page: Page) => page.locator(HEADER);
export const headerCells = (page: Page) => page.locator(HEADER_CELL);
export const headerCell = (page: Page, column: string) => page.locator(`${HEADER_CELL}[col-id="${column}"]`);
/** The right edge of a header, by which its column is resized. */
export const resizeHandle = (page: Page, column: string) => headerCell(page, column).locator(HEADER_EDGE);

// --- scrolling ---

/** The one element that scrolls, in both directions. All rows and the column header are in it. */
export const scroller = (page: Page) => page.locator(SCROLLER);
export const scrollTop = (page: Page) => scroller(page).evaluate((node) => node.scrollTop);
export const scrollLeft = (page: Page) => scroller(page).evaluate((node) => node.scrollLeft);
/** Jumps there, and answers with where that is: no further than the end. */
export const scrollTo = (page: Page, to: { top?: number; left?: number }) =>
  scroller(page).evaluate((node, place) => {
    node.scrollTo(place);
    return { top: node.scrollTop, left: node.scrollLeft };
  }, to);
/** To a part of the whole height: 1 is the end. */
export const scrollToPart = (page: Page, part: number) =>
  scroller(page).evaluate((node, share) => node.scrollTo({ top: node.scrollHeight * share }), part);
