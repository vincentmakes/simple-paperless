import { useCallback, useEffect, useRef, useState } from "react";

const PREFIX = "simplepaperless.";

/**
 * Turns whatever was stored into the values still worth keeping: leave out
 * anything unknown or of the wrong type and its default is used.
 */
export type PrefsValidator<T> = (raw: Record<string, unknown>) => Partial<T>;

export function loadPrefs<T extends object>(
  key: string,
  defaults: T,
  validate: PrefsValidator<T>,
): T {
  try {
    const stored = localStorage.getItem(PREFIX + key);
    if (stored === null) return { ...defaults };
    const raw: unknown = JSON.parse(stored);
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { ...defaults };
    const valid = validate(raw as Record<string, unknown>);
    const result = { ...defaults };
    for (const name of Object.keys(defaults) as (keyof T)[]) {
      const value = valid[name];
      if (value !== undefined) result[name] = value as T[keyof T];
    }
    return result;
  } catch {
    // Corrupt JSON, a validator that tripped over it, or blocked storage.
    return { ...defaults };
  }
}

export function savePrefs<T extends object>(key: string, value: T): void {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // Blocked or full storage: the preference lasts for this visit only.
  }
}

type Listener = (value: object) => void;
const listeners = new Map<string, Set<Listener>>();

export type PrefsPatch<T> = Partial<T> | ((current: T) => Partial<T>);

/**
 * A small object of UI preferences in localStorage. `update` merges a patch,
 * stores the result, and reaches every component that uses the same key.
 * `defaults` lists every known name (an optional one as `undefined` is
 * dropped), and both it and `validate` are read on mount only.
 */
export function usePrefs<T extends object>(
  key: string,
  defaults: T,
  validate: PrefsValidator<T>,
): [T, (patch: PrefsPatch<T>) => void] {
  const [prefs, setPrefs] = useState(() => loadPrefs(key, defaults, validate));
  const current = useRef(prefs);

  useEffect(() => {
    const listener: Listener = (value) => {
      current.current = value as T;
      setPrefs(value as T);
    };
    const group = listeners.get(key) ?? new Set();
    listeners.set(key, group.add(listener));
    return () => {
      group.delete(listener);
    };
  }, [key]);

  const update = useCallback(
    (patch: PrefsPatch<T>) => {
      const change = typeof patch === "function" ? patch(current.current) : patch;
      const next = { ...current.current, ...change };
      savePrefs(key, next);
      for (const listener of listeners.get(key) ?? []) listener(next);
    },
    [key],
  );

  return [prefs, update];
}
