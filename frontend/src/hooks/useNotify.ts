import { createContext, useContext } from "react";

export interface NotifyOptions {
  /** One button in the message, e.g. "Open" after an upload. */
  action?: { label: string; onClick: () => void };
}

/** App-wide messages, shown one at a time. The object is stable. */
export interface Notify {
  success: (message: string, options?: NotifyOptions) => void;
  error: (message: string, options?: NotifyOptions) => void;
  info: (message: string, options?: NotifyOptions) => void;
  /** Show a failed call in words. Ignores aborts and an ended session. */
  apiError: (err: unknown) => void;
}

export const NotifyContext = createContext<Notify | null>(null);

export function useNotify(): Notify {
  const value = useContext(NotifyContext);
  if (!value) throw new Error("useNotify needs a NotifyProvider");
  return value;
}
