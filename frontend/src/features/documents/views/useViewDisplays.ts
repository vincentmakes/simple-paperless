import { useCallback, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { api, ApiError } from "@/api/client";
import { useAuth, useBootstrap } from "@/hooks/useAuth";
import { useNotify } from "@/hooks/useNotify";
import { usePrefs } from "@/hooks/usePrefs";
import { appEvents } from "@/lib/appEvents";
import type { SavedView, ViewDisplay as SentDisplay } from "@/types";
import {
  fromServer,
  keepExisting,
  NO_DISPLAYS,
  toServer,
  validateDisplays,
  type ViewDisplay,
} from "./viewDisplay";

/** How long a look may take to be stored. The next change of a view waits for it. */
export const STORE_TIMEOUT_MS = 15_000;

/**
 * How the saved views look, and the order in which changes of them are sent. `views` is the list
 * as it is known now. It belongs to the page of the documents, which stays below an open one.
 */
export function useViewDisplays(views: readonly SavedView[] | undefined) {
  const { t } = useTranslation("documents");
  const notify = useNotify();
  const { sessionSignal } = useAuth();
  // Per user: the views that one does not see are not gone for the others.
  const { user } = useBootstrap();
  const [displays, setDisplays] = usePrefs(
    `documentViews.${user.id}`,
    NO_DISPLAYS,
    validateDisplays,
  );
  const known = useRef(views);
  useEffect(() => {
    known.current = views;
  });

  /** Settled when the last change is, with all that belongs to it. */
  const last = useRef<Promise<unknown>>(Promise.resolve());
  /** This account may not store its settings. */
  const refused = useRef(false);
  /** The view whose look is on its way: a list may still come with the one before. */
  const sending = useRef<number | null>(null);
  const left = useRef(false);
  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
    };
  }, []);

  /**
   * Send a change of the saved views once all before it are done, and give its answer. What
   * `after` does with that answer belongs to the change: the next one waits for it, the caller
   * does not. Rejects with an abort when the session has ended meanwhile.
   *
   * Paperless-ngx replaces all settings of a user at once, and may write to them itself when a view
   * is saved. Two changes side by side would each put back what the other has just changed.
   */
  const inTurn = useCallback(
    <T>(change: () => Promise<T>, after?: (answer: T) => Promise<void>): Promise<T> => {
      const answer = last.current.then(() => {
        sessionSignal.throwIfAborted();
        return change();
      });
      last.current = answer.then(after).catch(() => {});
      return answer.then((result) => {
        // The caller would tell the next user about it.
        sessionSignal.throwIfAborted();
        return result;
      });
    },
    [sessionSignal],
  );

  /**
   * Keep the look of a view that was just saved: in this browser at once, then in Paperless-ngx.
   * Never rejects, since the view is saved whatever comes of this. Only for `after` of `inTurn`.
   */
  const store = async (saved: SavedView, display: ViewDisplay): Promise<void> => {
    // It stays also when the server has it, which comes first (`displayFor`): a tab of Paperless-ngx
    // that was opened earlier writes back all the settings it knows, and the look is gone there.
    setDisplays(({ byView }) => ({ byView: { ...byView, [saved.id]: display } }));
    if (sessionSignal.aborted) return;
    appEvents.emit("savedViewsChanged", { saved });
    /** Whoever has gone to another page, or away, is told nothing. */
    const nobodyThere = () => left.current || sessionSignal.aborted;
    const onRefusal = () => {
      // For this account it is as if there were no such place: its views look as they were saved in
      // this browser. Not so if the server has an older look, which is then shown instead.
      const older = known.current?.find(({ id }) => id === saved.id)?.display;
      if (fromServer(older)) notify.error(t("views.displayNotStored"));
    };
    if (refused.current) {
      if (!nobodyThere()) onRefusal();
      return;
    }

    sending.current = saved.id;
    // Unlike other changes this one may be aborted: it may have been carried out all the same, and
    // then the server has the look that was wanted. Sending it again does no harm either.
    const limit = new AbortController();
    const timer = setTimeout(() => limit.abort(), STORE_TIMEOUT_MS);
    try {
      const stored = await api.put<SentDisplay>(
        `/saved-views/${saved.id}/display`,
        toServer(display),
        { signal: limit.signal },
      );
      if (nobodyThere()) return;
      appEvents.emit("savedViewsChanged", { saved: { ...saved, display: stored } });
    } catch (err) {
      const code = err instanceof ApiError ? err.code : null;
      if (code === "permission_denied") refused.current = true;
      if (nobodyThere()) return;
      if (code === "permission_denied") return onRefusal();
      if (code === "not_found") appEvents.emit("savedViewsChanged");
      notify.error(t("views.displayNotStored"));
    } finally {
      clearTimeout(timer);
      sending.current = null;
    }
  };

  return {
    inTurn,
    store,
    /** How the view was last saved, if anything is known of it. */
    displayFor: (view: SavedView): Partial<ViewDisplay> | undefined => {
      const here = displays.byView[view.id];
      if (here && sending.current === view.id) return here;
      return fromServer(view.display) ?? here;
    },
    /** Drop what this browser has of views that are not among these. */
    keepOnly: (ids: readonly number[]) => {
      if (keepExisting(displays, ids) === displays) return;
      setDisplays((current) => keepExisting(current, ids, displays));
    },
  };
}
