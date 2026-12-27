import { useCallback, useEffect, useMemo, useRef, type DependencyList } from "react";
import { isAbortError } from "@/api/client";

export interface RequestContext {
  /** Aborted when a newer run starts or the component unmounts. */
  signal: AbortSignal;
  /**
   * False once a newer run started or the component unmounted. This, not the
   * abort, guarantees the ordering: a response that already arrived cannot be
   * aborted. Check it before every `setState`.
   */
  isCurrent: () => boolean;
}

export interface LatestRequest {
  /**
   * Run `fn` as the newest request and invalidate the one before it. Always
   * settles; only an error of the current run is rethrown.
   */
  run: (fn: (context: RequestContext) => Promise<void>) => Promise<void>;
  /** Invalidate whatever is in flight without starting anything. */
  cancel: () => void;
}

/**
 * Overlapping requests where only the most recent one may write state. Use it
 * directly when the fetch is also called imperatively; otherwise prefer
 * `useApiQuery` or `useAbortableEffect`. The returned object is stable.
 */
export function useLatestRequest(): LatestRequest {
  const generation = useRef(0);
  const controller = useRef<AbortController | null>(null);

  const cancel = useCallback(() => {
    generation.current += 1;
    controller.current?.abort();
    controller.current = null;
  }, []);

  const run = useCallback(async (fn: (context: RequestContext) => Promise<void>) => {
    controller.current?.abort();
    const own = new AbortController();
    controller.current = own;
    const mine = ++generation.current;
    const isCurrent = () => mine === generation.current;
    try {
      await fn({ signal: own.signal, isCurrent });
    } catch (err) {
      if (!isCurrent() || isAbortError(err)) return;
      throw err;
    }
  }, []);

  useEffect(() => cancel, [cancel]);

  return useMemo(() => ({ run, cancel }), [run, cancel]);
}

/**
 * `useLatestRequest` tied to a dependency list, for an effect that writes
 * several states or fans out over `Promise.all`. The body handles its own
 * errors; one that escapes is logged.
 */
export function useAbortableEffect(
  effect: (context: RequestContext) => Promise<void>,
  deps: DependencyList,
): void {
  const { run } = useLatestRequest();
  useEffect(() => {
    run(effect).catch((err) => console.error(err));
    // The caller owns the dependency list, as with useEffect itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
