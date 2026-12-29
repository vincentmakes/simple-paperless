import { createContext } from "react";

/** The id of the next document in the inbox after this one, or `null`: go back to the list then. */
export type NextAfter = (id: number) => number | null;

export interface NextDocument {
  /**
   * The next document in the inbox: below the open one in the list it was opened from, or else the
   * first of the list. `null` when the list shows no other.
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
