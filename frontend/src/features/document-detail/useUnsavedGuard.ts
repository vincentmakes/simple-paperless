import { useEffect, useRef } from "react";
import { useBlocker } from "react-router";

export interface UnsavedGuard {
  /** Someone is about to leave: ask them. */
  asking: boolean;
  leave: () => void;
  stay: () => void;
  /** Let the next navigation pass, e.g. after deleting the document. */
  release: () => void;
}

/** Hold back navigation, and closing the tab, while there are unsaved changes. */
export function useUnsavedGuard(dirty: boolean): UnsavedGuard {
  const released = useRef(false);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty && !released.current && currentLocation.pathname !== nextLocation.pathname,
  );

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!released.current) event.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  return {
    asking: blocker.state === "blocked",
    leave: () => blocker.proceed?.(),
    stay: () => blocker.reset?.(),
    release: () => {
      released.current = true;
    },
  };
}
