import type { AxisNesting } from "@/components/grid/GroupByMenu";
import type { DocumentAxis } from "./useGroupAxes";
import type { AxisKey, SortChoice } from "./prefs";

/** What the toolbar and its phone counterpart show and do. */
export interface ListControls {
  search: string;
  onSearchChange: (search: string) => void;
  axes: readonly DocumentAxis[];
  groupBy: AxisKey | null;
  onGroupByChange: (axis: string | null) => void;
  /** The switches of the axes whose groups can be nested. */
  nestings: readonly AxisNesting[];
  onExpandAll: () => void;
  onCollapseAll: () => void;
  /** The order on screen; `null` is the server's, by relevance. */
  sort: SortChoice | null;
  /** The list only fell back to `sort`: choosing just that is a change, too. */
  sortIsFallback: boolean;
  /** The list is too long to be sorted here: only what the server can sort by is offered. */
  serverSorted: boolean;
  /**
   * Whether results are ranked by relevance (`active`), could be but the user
   * chose another order (`available`), or there is no search (`null`).
   */
  relevance: "active" | "available" | null;
  onSortByRelevance: () => void;
  onRefresh: () => void;
  countText: string;
}
