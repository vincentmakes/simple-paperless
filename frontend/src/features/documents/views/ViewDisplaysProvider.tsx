import { useCallback, useMemo, useRef, type ReactNode } from "react";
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
  withoutEntry,
  type ViewDisplay,
} from "./viewDisplay";
import { ViewDisplaysContext, type ViewDisplaysValue } from "./useViewDisplays";

/**
 * How the saved views look, and the order in which changes of them are sent.
 *
 * It is mounted for as long as the session lasts and not with the page, for two things that must
 * not begin anew when the user has been to another page: what is on its way, and that this account
 * may not store its settings.
 */
export default function ViewDisplaysProvider({ children }: { children: ReactNode }) {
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

  /** Settled when the last change is, with all that belongs to it. */
  const last = useRef<Promise<unknown>>(Promise.resolve());
  const refused = useRef(false);
  /** The view whose look is on its way: a list may still come with the one before. */
  const sending = useRef<number | null>(null);

  // Paperless-ngx replaces all settings of a user at once, and may write to them itself when a view
  // is saved. Two changes side by side would each put back what the other has just changed.
  const inTurn = useCallback<ViewDisplaysValue["inTurn"]>(
    (change, after) => {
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

  const store = useCallback(
    async (saved: SavedView, display: ViewDisplay) => {
      // First, so that it is not lost with a tab that is closed meanwhile.
      setDisplays(({ byView }) => ({ byView: { ...byView, [saved.id]: display } }));
      if (sessionSignal.aborted) return;
      appEvents.emit("savedViewsChanged", { saved });
      if (refused.current) return;
      sending.current = saved.id;
      try {
        const stored = await api.put<SentDisplay>(
          `/saved-views/${saved.id}/display`,
          toServer(display),
        );
        // From here on there is one source, which every device has.
        setDisplays((current) => withoutEntry(current, saved.id));
        if (!sessionSignal.aborted) {
          appEvents.emit("savedViewsChanged", { saved: { ...saved, display: stored } });
        }
      } catch (err) {
        if (sessionSignal.aborted) return;
        const code = err instanceof ApiError ? err.code : null;
        if (code === "permission_denied") {
          // No failure: this account may not change its settings. Its views look as they were
          // saved in this browser, and asking again would change nothing.
          refused.current = true;
          return;
        }
        if (code === "not_found") appEvents.emit("savedViewsChanged");
        notify.error(t("views.displayNotStored"));
      } finally {
        sending.current = null;
      }
    },
    [notify, sessionSignal, setDisplays, t],
  );

  const value = useMemo<ViewDisplaysValue>(
    () => ({
      displayFor: (view) => {
        const here = displays.byView[view.id];
        if (here && sending.current === view.id) return here;
        return fromServer(view.display) ?? here;
      },
      keepOnly: (ids) => {
        if (keepExisting(displays, ids) === displays) return;
        setDisplays((current) => keepExisting(current, ids, displays));
      },
      inTurn,
      store,
    }),
    [displays, setDisplays, inTurn, store],
  );
  return <ViewDisplaysContext.Provider value={value}>{children}</ViewDisplaysContext.Provider>;
}
