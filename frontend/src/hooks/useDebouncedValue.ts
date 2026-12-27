import { useEffect, useState } from "react";

/**
 * Settle a fast-changing value before anything expensive keys off it. Returns
 * `[debounced, pending]`; `pending` is true from the first change until the
 * value settles, so a list can show it is still answering the previous query.
 */
export function useDebouncedValue<T>(value: T, delayMs: number): [T, boolean] {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return [debounced, !Object.is(value, debounced)];
}
