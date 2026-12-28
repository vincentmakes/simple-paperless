/**
 * A `window.matchMedia` tests can steer; jsdom has none. Understands width
 * queries, `prefers-color-scheme` and `hover: hover`; every other query does not match.
 * Wrap the setters in `act()` once something is mounted.
 */

type Listener = (event: MediaQueryListEvent) => void;

const DESKTOP = 1280;
const state = { width: DESKTOP, dark: false, hover: false };
const lists = new Set<{ query: string; matches: boolean; listeners: Set<Listener> }>();

function evaluate(query: string): boolean {
  if (query.includes("prefers-color-scheme: dark")) return state.dark;
  if (query.includes("hover: hover")) return state.hover;
  const match = /\((max|min)-width:\s*([\d.]+)px\)/.exec(query);
  if (!match) return false;
  const value = Number(match[2]);
  return match[1] === "max" ? state.width <= value : state.width >= value;
}

export function installMatchMedia(): void {
  window.matchMedia = (query: string) => {
    const list = { query, matches: evaluate(query), listeners: new Set<Listener>() };
    lists.add(list);
    return {
      media: query,
      get matches() {
        return list.matches;
      },
      onchange: null,
      addEventListener: (_type: string, listener: Listener) => list.listeners.add(listener),
      removeEventListener: (_type: string, listener: Listener) => list.listeners.delete(listener),
      addListener: (listener: Listener) => list.listeners.add(listener),
      removeListener: (listener: Listener) => list.listeners.delete(listener),
      dispatchEvent: () => true,
    } as unknown as MediaQueryList;
  };
}

function update(change: Partial<typeof state>): void {
  Object.assign(state, change);
  for (const list of lists) {
    const matches = evaluate(list.query);
    if (matches === list.matches) continue;
    list.matches = matches;
    for (const listener of list.listeners) {
      listener({ matches, media: list.query } as MediaQueryListEvent);
    }
  }
}

export const setViewportWidth = (width: number) => update({ width });
export const setSystemDark = (dark: boolean) => update({ dark });
/** Whether there is a real mouse. */
export const setHover = (hover: boolean) => update({ hover });
export function resetMedia(): void {
  lists.clear();
  Object.assign(state, { width: DESKTOP, dark: false, hover: false });
}
