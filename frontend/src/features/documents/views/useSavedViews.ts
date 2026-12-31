import { useMemo, useRef, useState } from "react";
import { useApiQuery } from "@/hooks/useApiQuery";
import { useAppEvent } from "@/hooks/useAppEvent";
import { useAuth } from "@/hooks/useAuth";
import type { ListResponse, SavedView } from "@/types";

export interface SavedViewList {
  /**
   * As the server last listed them, with what was saved or deleted since. Undefined
   * until they have been loaded, and for a user who may not see any.
   */
  views: readonly SavedView[] | undefined;
  error: Error | null;
  refetch: () => void;
}

interface LoadedViews {
  listed: SavedView[];
  /** The number of the last change that this list includes. */
  includes: number;
}

interface Change {
  /** `null`: deleted. */
  view: SavedView | null;
  /** Its place among all changes. */
  number: number;
}

/** Only the list and the answer to a new look have one: any other answer says nothing about it. */
const withLookOf = (view: SavedView, before: SavedView | null | undefined): SavedView =>
  view.display || !before?.display ? view : { ...view, display: before.display };

/** The saved views of this user, kept up to date by `savedViewsChanged`. */
export function useSavedViews(): SavedViewList {
  const { can } = useAuth();
  const lastChange = useRef(0);
  const { data, error, refetch } = useApiQuery<ListResponse<SavedView>, LoadedViews>(
    can("view_savedview") ? "/saved-views" : null,
    // Every change is followed by a `refetch`, after which no older answer is taken:
    // the one that arrives was asked for after all changes there are by now.
    { select: ({ results }) => ({ listed: results, includes: lastChange.current }) },
  );
  // The list is loaded again after a change, but a view that was just saved is open
  // before that is done. Until then, the change is shown on top of the list there is.
  const [changes, setChanges] = useState<ReadonlyMap<number, Change>>(new Map());
  const record = (id: number, view: SavedView | null) => {
    const number = ++lastChange.current;
    setChanges((current) => {
      const before = current.get(id);
      // One that the list includes by now is compared with the list, below.
      const pending = before && before.number > (data?.includes ?? 0) ? before.view : null;
      return new Map(current).set(id, { view: view && withLookOf(view, pending), number });
    });
  };
  useAppEvent("savedViewsChanged", ({ saved, deleted }) => {
    if (saved) record(saved.id, saved);
    if (deleted !== undefined) record(deleted, null);
    refetch();
  });

  const views = useMemo(() => {
    if (!data) return undefined;
    const { listed, includes } = data;
    const pending = new Map([...changes].filter(([, { number }]) => number > includes));
    if (pending.size === 0) return listed;
    const known = new Set(listed.map(({ id }) => id));
    const added = [...pending].flatMap(([id, { view }]) => (view && !known.has(id) ? [view] : []));
    return [
      ...listed.flatMap((view) => {
        const change = pending.get(view.id);
        if (!change) return [view];
        // Whether it is the default is not in the answers either, and no change of a view changes it.
        return change.view
          ? [{ ...withLookOf(change.view, view), is_default: view.is_default }]
          : [];
      }),
      ...added,
    ];
  }, [data, changes]);
  return { views, error, refetch };
}
