import { useCallback, useMemo } from "react";
import { useLocation, useNavigate } from "react-router";
import { filterParams, parseFilters, type DocumentFilters } from "./filters";

/** The filters in the address, and the way to change them. */
export function useDocumentFilters() {
  const { search } = useLocation();
  const navigate = useNavigate();
  // The cleaned-up form: other addresses for the same filters load nothing new.
  const params = useMemo(() => filterParams(parseFilters(new URLSearchParams(search))), [search]);
  const filters = useMemo(() => parseFilters(new URLSearchParams(params)), [params]);
  const setFilters = useCallback(
    (next: DocumentFilters) => {
      // One step back undoes a whole search, not its last letter.
      const typingOn = filters.query !== "" && next.query !== "" && filters.query !== next.query;
      void navigate({ search: filterParams(next) }, { replace: typingOn });
    },
    [navigate, filters.query],
  );
  return { params, filters, setFilters };
}
