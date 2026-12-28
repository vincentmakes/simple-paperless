import { createContext, useContext } from "react";

export interface NotifyOptions {
  /** One button in the message, e.g. "Open" after an upload. */
  action?: { label: string; onClick: () => void };
  /** Stays until it is answered or closed, and gives way to other messages. */
  persistent?: boolean;
  /** A message takes the place of the one before it with the same key. */
  key?: string;
}

/** App-wide messages, shown one at a time. The object is stable. */
export interface Notify {
  success: (message: string, options?: NotifyOptions) => void;
  error: (message: string, options?: NotifyOptions) => void;
  info: (message: string, options?: NotifyOptions) => void;
  /** Show a failed call in words. Ignores aborts and an ended session. */
  apiError: (err: unknown) => void;
  /** Take the message with this key away: what it offers is out of date. */
  dismiss: (key: string) => void;
  /** Take all away but the persistent ones, which are about the app and not about the session. */
  clear: () => void;
}

export const NotifyContext = createContext<Notify | null>(null);

/** Lets an open dialog receive the messages; see `NotifyHost`. Returns the undo. */
export const NotifyHostContext = createContext<(host: HTMLElement) => () => void>(() => () => {});

export function useNotify(): Notify {
  const value = useContext(NotifyContext);
  if (!value) throw new Error("useNotify needs a NotifyProvider");
  return value;
}
