import { useCallback } from "react";
import { useLocation, useMatch, useNavigate } from "react-router";

interface DocumentLocationState {
  /** The document was opened from the list, so "back" is the list. */
  fromList?: boolean;
}

export interface DocumentNavigation {
  /** The `:id` of the open document, or `null` while the list shows. */
  openId: string | null;
  /**
   * Open a document over the list, keeping the list's query string. From an
   * open document (previous / next) it replaces it, so back is still the list.
   */
  openDocument: (id: number) => void;
  /** Back to the list, as it was. */
  closeDocument: () => void;
}

export function useDocumentNavigation(): DocumentNavigation {
  const navigate = useNavigate();
  const { search, state } = useLocation();
  const openId = useMatch("/documents/:id")?.params.id ?? null;
  const fromList = (state as DocumentLocationState | null)?.fromList === true;

  const openDocument = useCallback(
    (id: number) =>
      void navigate(
        { pathname: `/documents/${id}`, search },
        openId === null ? { state: { fromList: true } } : { state, replace: true },
      ),
    [navigate, search, state, openId],
  );

  const closeDocument = useCallback(() => {
    // Opened by its address: there is no list entry to go back to.
    if (fromList) void navigate(-1);
    else void navigate({ pathname: "/documents", search }, { replace: true });
  }, [navigate, search, fromList]);

  return { openId, openDocument, closeDocument };
}
