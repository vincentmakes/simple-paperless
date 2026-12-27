import { createContext } from "react";
import type { SelectionStore } from "./selection";

/** What group headers and the select-all box can do; they render inside the grid. */
export interface GroupHeaderActions {
  toggleGroup: (key: string) => void;
  /** `null`: rows cannot be selected, so there are no checkboxes. */
  selection: SelectionStore | null;
  /** Every id "select all" covers, collapsed groups included. */
  selectableIds: readonly number[];
}

export const GroupHeaderContext = createContext<GroupHeaderActions>({
  toggleGroup: () => {},
  selection: null,
  selectableIds: [],
});
