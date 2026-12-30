import { createContext, useContext } from "react";
import type { SavedView } from "@/types";
import type { ViewDisplay } from "./viewDisplay";

export interface ViewDisplaysValue {
  /** How the view was last saved, if anything is known of it. */
  displayFor: (view: SavedView) => Partial<ViewDisplay> | undefined;
  /** Drop what this browser has of views that are not among these. */
  keepOnly: (ids: readonly number[]) => void;
  /**
   * Send a change of the saved views once all before it are done, and give its answer. What
   * `after` does with that answer belongs to the change: the next one waits for it, the caller
   * does not. Rejects with an abort when the session has ended meanwhile.
   */
  inTurn: <T>(change: () => Promise<T>, after?: (answer: T) => Promise<void>) => Promise<T>;
  /**
   * Keep the look of a view that was just saved: in this browser at once, then in Paperless-ngx.
   * Never rejects, since the view is saved whatever comes of this. Only for `after` of `inTurn`.
   */
  store: (saved: SavedView, display: ViewDisplay) => Promise<void>;
}

export const ViewDisplaysContext = createContext<ViewDisplaysValue | null>(null);

export function useViewDisplays(): ViewDisplaysValue {
  const value = useContext(ViewDisplaysContext);
  if (!value) throw new Error("useViewDisplays needs a ViewDisplaysProvider");
  return value;
}
