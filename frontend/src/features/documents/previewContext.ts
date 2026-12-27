import { createContext } from "react";
import type { GroupedRow } from "@/components/grid/rowGrouping";
import type { DocumentRow } from "@/types";

export interface PreviewActions {
  /** The document in the preview panel, `null` while it is closed. */
  shownId: number | null;
  /** Show this document, or close the panel when it is the one shown. */
  toggle: (row: GroupedRow<DocumentRow>) => void;
}

/** Connects the eye in each row, which renders inside the grid, to the page. */
export const PreviewContext = createContext<PreviewActions>({ shownId: null, toggle: () => {} });
