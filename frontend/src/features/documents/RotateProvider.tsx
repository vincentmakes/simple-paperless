import type { ReactNode } from "react";
import { RotateContext } from "./rotateContext";
import { useRotate } from "./useRotate";

/**
 * Knows which documents are being turned, on every page: a turn may take minutes, and whoever comes
 * back from another page must not start a second one meanwhile. Below `RequireAuth`, so that it ends
 * with the session.
 */
export default function RotateProvider({ children }: { children: ReactNode }) {
  return <RotateContext.Provider value={useRotate()}>{children}</RotateContext.Provider>;
}
