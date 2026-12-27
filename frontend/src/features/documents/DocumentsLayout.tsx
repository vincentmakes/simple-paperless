import Box from "@mui/material/Box";
import { Suspense, useEffect, useRef, type FocusEvent } from "react";
import { useTranslation } from "react-i18next";
import { Outlet } from "react-router";
import LoadingState from "@/components/LoadingState";
import { usePageTitle } from "@/hooks/usePageTitle";
import DocumentsPage from "./DocumentsPage";
import { useDocumentNavigation } from "./useDocumentNavigation";

const EDITABLE = "input, textarea, select, [contenteditable=true]";

/**
 * The document list with an open document on top of it. The list stays mounted
 * and laid out underneath, hidden from sight, focus and assistive technology,
 * so its state and scroll position are untouched when the document closes.
 */
export default function DocumentsLayout() {
  const { t } = useTranslation();
  const { openId, closeDocument } = useDocumentNavigation();
  const open = openId !== null;
  const overlay = useRef<HTMLDivElement>(null);
  const lastFocused = useRef<HTMLElement | null>(null);

  // The open document names the tab itself.
  usePageTitle(open ? null : t("nav.documents"));

  // Focus follows the surface in use and returns to the row it came from.
  useEffect(() => {
    if (!open) return;
    if (!overlay.current?.contains(document.activeElement)) {
      overlay.current?.focus({ preventScroll: true });
    }
    return () => {
      const target = lastFocused.current;
      if (target?.isConnected) target.focus({ preventScroll: true });
    };
  }, [open]);

  // Dialogs and open menus keep their Escape to themselves; one typed into a
  // field is about the field.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      if (event.target instanceof Element && event.target.closest(EDITABLE)) return;
      closeDocument();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, closeDocument]);

  return (
    <Box sx={{ position: "relative", height: "100%" }}>
      <Box
        data-testid="document-list"
        inert={open}
        onFocus={(event: FocusEvent<HTMLElement>) => {
          lastFocused.current = event.target;
        }}
        sx={{ height: "100%", visibility: open ? "hidden" : "visible" }}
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
  );
}
