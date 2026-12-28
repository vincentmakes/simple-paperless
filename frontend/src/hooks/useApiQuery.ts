import { useCallback, useEffect, useRef, useState } from "react";
import { api, isAbortError } from "@/api/client";
import { useLatestRequest } from "./useLatestRequest";

export interface ApiQueryOptions<T, S> {
  /** Map the payload before it is stored. Need not be stable. */
  select?: (raw: T) => S;
  /** Keep the last data on screen while a new request runs. Default true. */
  keepPreviousData?: boolean;
}

export interface ApiQueryResult<S> {
  data: S | undefined;
  loading: boolean;
  /** Never an abort. The previous data stays available next to it. */
  error: Error | null;
  /** Ask again. An answer to a request from before this call is not taken any more. */
  refetch: () => void;
}

/**
 * A GET keyed on its path, with ordering guaranteed. Pass `null` to stay idle,
 * which also cancels what is in flight and clears the data.
 */
export function useApiQuery<T, S = T>(
  path: string | null,
  { select, keepPreviousData = true }: ApiQueryOptions<T, S> = {},
): ApiQueryResult<S> {
  const [data, setData] = useState<S | undefined>(undefined);
  const [loading, setLoading] = useState(path !== null);
  const [error, setError] = useState<Error | null>(null);
  const [nonce, setNonce] = useState(0);
  const { run, cancel } = useLatestRequest();

  const latestSelect = useRef(select);
  useEffect(() => {
    latestSelect.current = select;
  });

  useEffect(() => {
    setError(null);
    if (path === null) {
      cancel();
      setData(undefined);
      setLoading(false);
      return;
    }
    setLoading(true);
    if (!keepPreviousData) setData(undefined);
    void run(async ({ signal, isCurrent }) => {
      try {
        const raw = await api.get<T>(path, { signal });
        if (!isCurrent()) return;
        const map = latestSelect.current;
        setData(map ? map(raw) : (raw as unknown as S));
      } catch (err) {
        if (!isCurrent() || isAbortError(err)) return;
        setError(err instanceof Error ? err : new Error(String(err)));
      }
      if (isCurrent()) setLoading(false);
    });
  }, [path, nonce, keepPreviousData, run, cancel]);

  const refetch = useCallback(() => {
    // The effect above sends the new request, but only after the next render. An
    // older answer that arrives until then may be from before what the caller knows of.
    cancel();
    setNonce((n) => n + 1);
  }, [cancel]);
  return { data, loading, error, refetch };
}
