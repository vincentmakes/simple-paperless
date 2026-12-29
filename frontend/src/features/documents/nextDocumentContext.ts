import { createContext } from "react";

/** The id of the document after this one, or `null`: go back to the list then. */
export type NextAfter = (id: number) => number | null;

export interface NextDocument {
  /**
   * What comes after an open document in the list it was opened from. `null` after the last one,
   * and for a document that was not opened from the list.
   */
  nextAfter: NextAfter;
  /** The list says how to find it. Returns the undo. */
  provide: (nextAfter: NextAfter) => () => void;
}

/**
 * Between the list and the document over it, siblings in `DocumentsLayout`. Without imports from
 * the grid: the page of a document has no use for it.
 */
export const NextDocumentContext = createContext<NextDocument>({
  nextAfter: () => null,
  provide: () => () => {},
});
