import Box from "@mui/material/Box";
import { Suspense, useEffect, useMemo, useRef, type FocusEvent } from "react";
import { useTranslation } from "react-i18next";
import { Outlet } from "react-router";
import LoadingState from "@/components/LoadingState";
import { useEscapeKey } from "@/hooks/useEscapeKey";
import { usePageTitle } from "@/hooks/usePageTitle";
import DocumentsPage from "./DocumentsPage";
import { NextDocumentContext, type NextAfter, type NextDocument } from "./nextDocumentContext";
import { RotateContext } from "./rotateContext";
import { useDocumentNavigation } from "./useDocumentNavigation";
import { useRotate } from "./useRotate";

/**
 * The document list with an open document on top of it. The list stays mounted
 * and laid out underneath, hidden from sight, focus and assistive technology,
 * so its state and scroll position are untouched when the document closes. It also
 * knows which document comes next, and tells the open one through a context.
 */
export default function DocumentsLayout() {
  const { t } = useTranslation();
  const { openId, closeDocument } = useDocumentNavigation();
  const open = openId !== null;
  const overlay = useRef<HTMLDivElement>(null);
  const lastFocused = useRef<HTMLElement | null>(null);

  // The open document names the tab itself.
  usePageTitle(open ? null : t("nav.documents"));

  const source = useRef<NextAfter | null>(null);
  const nextDocument = useMemo<NextDocument>(
    () => ({
      nextAfter: (id) => source.current?.(id) ?? null,
      provide: (nextAfter) => {
        source.current = nextAfter;
        return () => {
          source.current = null;
        };
      },
    }),
    [],
  );

  const rotate = useRotate();

  // Focus follows the surface in use. The next document takes the button away that led to it.
  useEffect(() => {
    if (openId !== null && !overlay.current?.contains(document.activeElement)) {
      overlay.current?.focus({ preventScroll: true });
    }
  }, [openId]);
  // It returns to the row it came from, or to the list if that row is gone. The row of a document
  // that was taken out of the inbox often goes a moment later, when the list has heard of the
  // change, and would take the focus along.
  const list = useRef<HTMLDivElement>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open) wasOpen.current = true;
    if (open || !wasOpen.current) return;
    const target = lastFocused.current;
    if (target?.isConnected) target.focus({ preventScroll: true });
    const catchFocus = () => {
      if (target?.isConnected || document.activeElement !== document.body) return;
      list.current?.focus({ preventScroll: true });
    };
    const removals = new MutationObserver(catchFocus);
    const stop = () => {
      removals.disconnect();
      document.removeEventListener("focusin", movedOn);
    };
    const movedOn = (event: Event) => {
      if (event.target !== target) stop();
    };
    // The whole page: the document may have been opened from the preview, which is not in the list.
    removals.observe(document.body, { childList: true, subtree: true });
    document.addEventListener("focusin", movedOn);
    catchFocus();
    return stop;
  }, [open]);

  useEscapeKey(open, closeDocument);

  return (
    <NextDocumentContext.Provider value={nextDocument}>
      <RotateContext.Provider value={rotate}>
        <Box sx={{ position: "relative", height: "100%" }}>
          <Box
            ref={list}
            tabIndex={-1}
            data-testid="document-list"
            inert={open}
            onFocus={(event: FocusEvent<HTMLElement>) => {
              lastFocused.current = event.target;
            }}
            sx={{
              height: "100%",
              visibility: open ? "hidden" : "visible",
              "&:focus-visible": { outline: "none" },
            }}
          >
            <DocumentsPage />
          </Box>
          {open && (
            <Box
              ref={overlay}
              tabIndex={-1}
              data-testid="document-overlay"
              sx={{
                position: "absolute",
                inset: 0,
                bgcolor: "background.default",
                "&:focus-visible": { outline: "none" },
              }}
            >
              <Suspense fallback={<LoadingState />}>
                <Outlet />
              </Suspense>
            </Box>
          )}
        </Box>
      </RotateContext.Provider>
    </NextDocumentContext.Provider>
  );
}
