import { useContext, useLayoutEffect, useRef } from "react";
import { NotifyHostContext } from "./useNotify";

/**
 * Where messages appear while a dialog is open. An open dialog keeps the
 * keyboard inside itself and hides everything else from screen readers, so a
 * message has to be part of it. Render one inside every dialog.
 */
export default function NotifyHost({ open }: { open: boolean }) {
  const register = useContext(NotifyHostContext);
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (open && ref.current) return register(ref.current);
  }, [open, register]);
  return <div ref={ref} />;
}
