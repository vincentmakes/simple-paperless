import { createContext } from "react";
import type { GroupedRow } from "@/components/grid/rowGrouping";
import type { DocumentRow } from "@/types";

export interface RowActions {
  removeFromInbox: (row: GroupedRow<DocumentRow>, byKeyboard: boolean) => void;
  /** The documents whose change is on its way. */
  pending: ReadonlySet<number>;
  /** The button of this row is leaving the page, perhaps with the focus. */
  onButtonGone: (row: GroupedRow<DocumentRow>) => void;
}

/** Connects "Remove from inbox" in each row of an inbox list, which renders inside the grid, to the page. */
export const RowActionsContext = createContext<RowActions>({
  removeFromInbox: () => {},
  pending: new Set(),
  onButtonGone: () => {},
});
