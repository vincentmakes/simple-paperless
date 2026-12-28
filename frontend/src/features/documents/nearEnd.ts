/** With fewer rows than this below the last one on screen, a long list loads its next page. */
export const LOAD_AHEAD_ROWS = 100;

/** `lastRow` is the index of the last row the grid has drawn, -1 when it has none. */
export const isNearEnd = (lastRow: number, rowCount: number): boolean =>
  lastRow >= 0 && rowCount - 1 - lastRow <= LOAD_AHEAD_ROWS;
