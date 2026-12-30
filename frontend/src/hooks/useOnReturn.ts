import { useEffect, useRef } from "react";

/** Whoever goes back and forth between two apps does not cause a request each time. */
export const RETURN_INTERVAL_MS = 30_000;

/**
 * Run `callback` when the user comes back to the app: from another tab or app, or with the browser's
 * Back to a page it had kept. An app that is installed stays open for days, and what it shows was
 * changed elsewhere meanwhile. At most once per `minInterval`, counted from the mount on, since what
 * is mounted has just been loaded. Not without a connection, where it could only fail; the next return
 * runs it then. The callback need not be stable.
 */
export function useOnReturn(callback: () => void, minInterval = RETURN_INTERVAL_MS): void {
  const latest = useRef(callback);
  useEffect(() => {
    latest.current = callback;
  });
  useEffect(() => {
    let last = Date.now();
    const onReturn = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < minInterval) return;
      // `false` is certain, `true` is not: a phone that wakes up may say so before its network is there.
      if (!navigator.onLine) return;
      // Both events may come for one return.
      last = Date.now();
      latest.current();
    };
    // Any other `pageshow` is a load, and has everything from the server already.
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) onReturn();
    };
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [minInterval]);
}
