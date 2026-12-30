import { useCallback, useEffect, useMemo, useState } from "react";
import type { SavedView } from "@/types";
import { DEFAULT_SORT, type SortChoice } from "./prefs";
import { orderOfView } from "./views/viewOrder";

export interface ListOrder {
  /** The order on screen; `null` is the server's, by relevance. */
  sort: SortChoice | null;
  setSort: (sort: SortChoice) => void;
  /** During a search. */
  sortByRelevance: () => void;
  /** Back to the order of the open view. */
  resetViewSort: () => void;
}

/**
 * The order of the list, from one of three places. A search and a saved view
 * have one of their own, which lasts as long as they do; the usual one, for
 * browsing, is left alone meanwhile.
 */
export function useListOrder(
  view: SavedView | null,
  searching: boolean,
  usual: SortChoice | null,
  onUsualChange: (sort: SortChoice) => void,
): ListOrder {
  const [inSearch, setInSearch] = useState<SortChoice | null>(null);
  useEffect(() => {
    if (!searching) setInSearch(null);
  }, [searching]);
  const [inView, setInView] = useState<{ id: number; sort: SortChoice | null } | null>(null);
  const resetViewSort = useCallback(() => setInView(null), []);

  let sort = searching ? inSearch : (usual ?? DEFAULT_SORT);
  if (view) {
    // Relevance was a choice for a search, and means nothing without one.
    const chosen = inView?.id === view.id && (inView.sort !== null || searching);
    sort = chosen ? inView.sort : orderOfView(view, searching);
  }
  // The same object for the same order, or every render would make new columns, from which the grid
  // takes its order: a click on a header at that moment would be undone.
  const { column, direction } = sort ?? {};
  const stable = useMemo(
    () => (column && direction ? { column, direction } : null),
    [column, direction],
  );
  return {
    sort: stable,
    setSort: (next) => {
      if (view) setInView({ id: view.id, sort: next });
      else if (searching) setInSearch(next);
      else onUsualChange(next);
    },
    sortByRelevance: () => (view ? setInView({ id: view.id, sort: null }) : setInSearch(null)),
    resetViewSort,
  };
}
