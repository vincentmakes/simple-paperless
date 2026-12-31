import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, ApiError } from "@/api/client";
import { appEvents } from "@/lib/appEvents";
import type { DefaultView, SavedView, SavedViewInput } from "@/types";
import {
  filterParams,
  fromViewFilters,
  sameFilters,
  toViewFilters,
  type DocumentFilters,
} from "../filters";
import type { DocumentPrefs } from "../prefs";
import type { ListOrder } from "../useListOrder";
import type { useDocumentFilters } from "../useDocumentFilters";
import type { SavedViewList } from "./useSavedViews";
import { useViewDisplays } from "./useViewDisplays";
import { displayOf } from "./viewDisplay";
import { fromOrdering, orderOfView, sameSort, toOrdering } from "./viewOrder";

/** What Paperless-ngx starts with; also stored for an order that cannot be. */
const DEFAULT_ORDERING = "-created";
/** The longest text a rule of a view can hold. */
const MAX_SAVED_QUERY = 255;

export interface ViewActions {
  /** The view in the address. */
  active: SavedView | null;
  /** The filters, the search or the order are not the ones of the view any more. */
  changed: boolean;
  /** Whether a new view can have the order on screen. If not, it gets the usual one. */
  orderSavable: boolean;
  /** An update of the open view cannot keep it either, and leaves the one of the view. */
  orderLost: boolean;
  /** Something of the change could be saved. */
  updatable: boolean;
  /** Show what the view says, also when it is open and was changed. */
  apply: (view: SavedView) => void;
  /** As `apply`, when the app starts: Back does not lead to the list as it was before. */
  start: (view: SavedView) => void;
  /** Go on without the view, with these filters or the ones there are. */
  leave: (filters?: DocumentFilters) => void;
  /**
   * These reject with the gateway's error, or with one that only `explain` knows. They are done when the view is; its look goes to
   * Paperless-ngx after that, and nobody has to wait for it.
   */
  create: (name: string) => Promise<void>;
  update: () => Promise<void>;
  rename: (view: SavedView, name: string) => Promise<void>;
  remove: (view: SavedView) => Promise<void>;
  /** The view the app opens with from now on, for this user alone; `null`: all documents. */
  setDefault: (view: SavedView | null) => Promise<void>;
  updating: boolean;
  /** Why the filters cannot be saved, for the errors that are about them. */
  explain: (err: unknown) => string | null;
}

interface Options {
  list: SavedViewList;
  address: Pick<ReturnType<typeof useDocumentFilters>, "filters" | "viewId" | "goTo">;
  active: SavedView | null;
  order: ListOrder;
  prefs: DocumentPrefs;
  onPrefsChange: (patch: Partial<DocumentPrefs>) => void;
}

/** The period of "Recently added" is relative to today, and a view has only fixed dates to keep. */
class RecentNotSavedError extends Error {}

function refuseRecent(filters: DocumentFilters) {
  if (filters.added_days) throw new RecentNotSavedError("A view cannot keep added_days");
}

/** Send a change; if the view turns out to be gone, the list has to learn it. */
async function send<T>(request: Promise<T>): Promise<T> {
  try {
    return await request;
  } catch (err) {
    if (err instanceof ApiError && err.code === "not_found") appEvents.emit("savedViewsChanged");
    throw err;
  }
}

/** Everything that can be done with saved views, and how the open one compares with the list. */
export function useViewActions({
  list,
  address,
  active,
  order,
  prefs,
  onPrefsChange,
}: Options): ViewActions {
  const { t } = useTranslation("documents");
  const { filters, viewId, goTo } = address;
  const [updating, setUpdating] = useState(false);

  const { views } = list;
  const { displayFor, keepOnly, inTurn, store } = useViewDisplays(views);
  useEffect(() => {
    if (views) keepOnly(views.map(({ id }) => id));
    // Only a change of the views can tell that one is gone, not a change of the entries.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [views]);
  // A view that was deleted, or that this user cannot see: its filters still work.
  const missing = viewId !== null && views !== undefined && active === null;
  useEffect(() => {
    if (missing) goTo(filters, null, { replace: true });
  }, [missing, goTo, filters]);

  const searching = filters.query !== "";
  const { sort } = order;
  const stored = active && fromOrdering(active.ordering, searching);
  const filtersDiffer = active !== null && !sameFilters(filters, fromViewFilters(active.filters));
  const changed =
    active !== null && (filtersDiffer || !sameSort(sort, orderOfView(active, searching)));
  const keepsOrder = active !== null && sameSort(sort, stored);
  const orderSavable = toOrdering(sort) !== null;
  const orderLost = active !== null && !orderSavable && !keepsOrder;

  /** Put a view into the address. Its filters are the gateway's: the inbox comes back as tags. */
  const open = (view: SavedView, replace: boolean) => {
    order.resetViewSort();
    goTo(fromViewFilters(view.filters), view.id, { replace });
  };
  /** The same with its look, for a view that was chosen and not just saved. */
  const show = (view: SavedView, replace: boolean) => {
    open(view, replace);
    const display = displayFor(view);
    if (display) onPrefsChange(display);
  };

  // Saving takes a moment, in which the user can go on filtering, or leave the page.
  const here = `${viewId}?${filterParams(filters)}`;
  const latest = useRef<string | null>(here);
  useEffect(() => {
    latest.current = here;
    return () => {
      latest.current = null;
    };
  }, [here]);
  const finish = (saved: SavedView) => {
    // It tells the list, so that the view is there when it is opened.
    const stored = store(saved, displayOf(prefs));
    if (latest.current === here) open(saved, true);
    return stored;
  };

  return {
    active,
    changed,
    orderSavable,
    orderLost,
    updatable: filtersDiffer || (changed && !orderLost),
    updating,
    apply: (view) => show(view, view.id === viewId && !changed),
    start: (view) => show(view, true),
    leave: (next = filters) => {
      order.resetViewSort();
      goTo(next, null);
    },
    create: async (name) => {
      refuseRecent(filters);
      const body: SavedViewInput = {
        name,
        filters: toViewFilters(filters),
        ordering: toOrdering(sort) ?? DEFAULT_ORDERING,
      };
      await inTurn(() => send(api.post<SavedView>("/saved-views", body)), finish);
    },
    update: async () => {
      if (!active || updating) return;
      refuseRecent(filters);
      // An order this app cannot show stays, as long as nobody chose another one.
      const ordering = (keepsOrder ? null : toOrdering(sort)) ?? active.ordering;
      const body: Partial<SavedViewInput> = {
        filters: toViewFilters(filters),
        ...(ordering && { ordering }),
      };
      setUpdating(true);
      try {
        await inTurn(() => send(api.patch<SavedView>(`/saved-views/${active.id}`, body)), finish);
      } finally {
        setUpdating(false);
      }
    },
    rename: async (view, name) => {
      const saved = await inTurn(() => send(api.patch<SavedView>(`/saved-views/${view.id}`, { name })));
      appEvents.emit("savedViewsChanged", { saved });
    },
    remove: async (view) => {
      await inTurn(() => send(api.delete(`/saved-views/${view.id}`)));
      appEvents.emit("savedViewsChanged", { deleted: view.id });
    },
    setDefault: async (view) => {
      const body: DefaultView = { view: view?.id ?? null };
      await inTurn(() => send(api.put<DefaultView>("/saved-views/default", body)));
      // The list says which one it is.
      appEvents.emit("savedViewsChanged");
    },
    explain: (err) => {
      if (err instanceof RecentNotSavedError) return t("views.recentNotSaved");
      const fields = err instanceof ApiError ? err.fields : undefined;
      if (fields?.query) return t("views.queryTooLong", { max: MAX_SAVED_QUERY });
      if (fields?.inbox) {
        return filters.tags_any.length ? t("views.inboxWithTags") : t("views.noInboxTag");
      }
      return null;
    },
  };
}

