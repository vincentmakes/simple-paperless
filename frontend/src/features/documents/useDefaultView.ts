import { useContext, useEffect, useRef } from "react";
import { AppStartContext } from "@/hooks/appStart";
import { useAuth, useBootstrap } from "@/hooks/useAuth";
import type { SavedView } from "@/types";
import type { SavedViewList } from "./views/useSavedViews";

/**
 * Opens the user's default view when the app starts: the first time the list is shown, and only if
 * the address asks for nothing else. Says whether the documents have to wait for that.
 *
 * @param plain The address is the list of all documents: no filter, no view, no open document.
 */
export function useDefaultView(
  plain: boolean,
  { views, error }: SavedViewList,
  open: (view: SavedView) => void,
): boolean {
  const { pending, done } = useContext(AppStartContext);
  const { can } = useAuth();
  const { default_view: id } = useBootstrap();
  const view = views?.find((one) => one.id === id);
  const undecided = views === undefined && error === null;
  const wait =
    pending && plain && id !== null && can("view_savedview") && (undecided || view !== undefined);

  const latestOpen = useRef(open);
  useEffect(() => {
    latestOpen.current = open;
  });
  useEffect(() => {
    if (!pending) return;
    // Once the view is in the address, that is not plain any more. Not before: the router takes a
    // moment to get there, in which the list would ask for all documents.
    if (!wait) done();
    else if (view) latestOpen.current(view);
  }, [pending, wait, view, done]);
  return wait;
}
