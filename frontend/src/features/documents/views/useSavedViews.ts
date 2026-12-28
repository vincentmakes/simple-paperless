import { useEffect, useMemo, useState } from "react";
import { useApiQuery } from "@/hooks/useApiQuery";
import { useAppEvent } from "@/hooks/useAppEvent";
import { useAuth } from "@/hooks/useAuth";
import type { ListResponse, SavedView } from "@/types";

export interface SavedViewList {
  /** Undefined until they have been loaded, and for a user who may not see any. */
  views: readonly SavedView[] | undefined;
  /** Their ids as the server last listed them. */
  listedIds: readonly number[] | undefined;
  error: Error | null;
  refetch: () => void;
}

/** The saved views of this user, kept up to date by `savedViewsChanged`. */
export function useSavedViews(): SavedViewList {
  const { can } = useAuth();
  const { data, error, refetch } = useApiQuery<ListResponse<SavedView>, SavedView[]>(
    can("view_savedview") ? "/saved-views" : null,
    { select: ({ results }) => results },
  );
  // What changed since the list was loaded; `null` is deleted. The list is loaded
  // again as well, but a view that was just saved is open before that is done.
  const [changes, setChanges] = useState<ReadonlyMap<number, SavedView | null>>(new Map());
  useEffect(() => setChanges(new Map()), [data]);
  useAppEvent("savedViewsChanged", ({ saved, deleted }) => {
    if (saved) setChanges((current) => new Map(current).set(saved.id, saved));
    if (deleted !== undefined) setChanges((current) => new Map(current).set(deleted, null));
    refetch();
  });

  const views = useMemo(() => {
    if (!data || changes.size === 0) return data;
    const known = new Set(data.map(({ id }) => id));
    const added = [...changes].flatMap(([id, view]) => (view && !known.has(id) ? [view] : []));
    return [
      ...data.flatMap((view) => {
        const changed = changes.get(view.id);
        return changed === null ? [] : [changed ?? view];
      }),
      ...added,
    ];
  }, [data, changes]);
  const listedIds = useMemo(() => data?.map(({ id }) => id), [data]);
  return { views, listedIds, error, refetch };
}
