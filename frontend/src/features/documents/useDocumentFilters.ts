import { useCallback, useMemo } from "react";
import { useLocation, useNavigate } from "react-router";
import { filterParams, parseFilters, parseViewId, type DocumentFilters } from "./filters";

/** The filters and the saved view in the address, and the ways to change them. */
export function useDocumentFilters() {
  const { search } = useLocation();
  const navigate = useNavigate();
  // The cleaned-up form: other addresses for the same filters load nothing new.
  const params = useMemo(() => filterParams(parseFilters(new URLSearchParams(search))), [search]);
  const filters = useMemo(() => parseFilters(new URLSearchParams(params)), [params]);
  const viewId = useMemo(() => parseViewId(new URLSearchParams(search)), [search]);

  /** Show these filters, as the ones of a view or of none. */
  const goTo = useCallback(
    (next: DocumentFilters, view: number | null, { replace = false } = {}) => {
      const address = [filterParams(next), ...(view === null ? [] : [`view=${view}`])];
      void navigate({ search: address.filter(Boolean).join("&") }, { replace });
    },
    [navigate],
  );
  /** Changed filters stay within the view: it can be updated, or reset. */
  const setFilters = useCallback(
    (next: DocumentFilters) => {
      // One step back undoes a whole search, not its last letter.
      const typingOn = filters.query !== "" && next.query !== "" && filters.query !== next.query;
      goTo(next, viewId, { replace: typingOn });
    },
    [goTo, viewId, filters.query],
  );
  return { params, filters, viewId, setFilters, goTo };
}
