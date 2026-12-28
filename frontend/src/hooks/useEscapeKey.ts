import { useEffect, useRef } from "react";

const EDITABLE = "input, textarea, select, [contenteditable=true]";
const OVERLAY = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';

/**
 * Escape closes a surface that is not a dialog. One typed into a field is about
 * the field, and one pressed in a dialog or menu is about that. MUI's own keep
 * the key to themselves; this holds for others too.
 */
export function useEscapeKey(active: boolean, onEscape: () => void): void {
  const latest = useRef(onEscape);
  useEffect(() => {
    latest.current = onEscape;
  });
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      if (event.target instanceof Element && event.target.closest(`${EDITABLE}, ${OVERLAY}`)) return;
      // One key press closes one thing.
      event.preventDefault();
      latest.current();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active]);
}
