import { createContext } from "react";
import type { SelectionStore } from "@/components/grid/selection";
import type { DocumentRow } from "@/types";

export interface PhoneList {
  /** Taps select rows instead of opening them. */
  selecting: boolean;
  selection: SelectionStore | null;
  startSelecting: (row: DocumentRow) => void;
}

/** What the rows inside the grid need to know about the page around it. */
export const PhoneListContext = createContext<PhoneList>({
  selecting: false,
  selection: null,
  startSelecting: () => {},
});
