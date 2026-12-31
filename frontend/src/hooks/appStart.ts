import { createContext } from "react";

export interface AppStart {
  /** The list of documents has not been shown yet since the app was opened, or since the sign-in. */
  pending: boolean;
  /** It has, or something else was asked for: from now on the start is over. */
  done: () => void;
}

/**
 * Between `AppLayout`, which lasts as long as the session, and the documents page, which goes
 * whenever another page is opened. Without a layout around it, the start is over. No imports from
 * the documents: the layout is in the first bundle.
 */
export const AppStartContext = createContext<AppStart>({ pending: false, done: () => {} });
