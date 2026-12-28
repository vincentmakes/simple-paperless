import { act, renderHook } from "@testing-library/react";
import { useEffect } from "react";
import { usePrefs } from "./usePrefs";

const KEY = "simplepaperless.grid";
const DEFAULTS = { size: 10, group: "none" };
const validate = (raw: Record<string, unknown>) => ({
  ...(typeof raw.size === "number" && { size: raw.size }),
  ...(["none", "tag"].includes(raw.group as string) && { group: raw.group as string }),
});
const mount = () => renderHook(() => usePrefs("grid", DEFAULTS, validate));

it.each([
  ["nothing", null, DEFAULTS],
  ["corrupt JSON", "{oops", DEFAULTS],
  ["another shape", "[1]", DEFAULTS],
  ["an invalid value", '{"size":"big","group":"tag"}', { size: 10, group: "tag" }],
  ["an unknown name", '{"size":5,"legacy":true}', { size: 5, group: "none" }],
])("loads from %s", (_name, stored, expected) => {
  if (stored !== null) localStorage.setItem(KEY, stored);
  expect(mount().result.current[0]).toEqual(expected);
});

it("falls back to the defaults when the validator throws", () => {
  localStorage.setItem(KEY, "{}");
  const { result } = renderHook(() =>
    usePrefs("grid", DEFAULTS, () => {
      throw new Error("x");
    }),
  );
  expect(result.current[0]).toEqual(DEFAULTS);
});

it("merges patches, stores them and tells everyone using the key", () => {
  const [a, b] = [mount(), mount()];
  act(() => {
    a.result.current[1]({ size: 20 });
    a.result.current[1]((current) => ({ size: current.size + 1 }));
  });
  expect(a.result.current[0]).toEqual({ size: 21, group: "none" });
  expect(b.result.current[0]).toEqual({ size: 21, group: "none" });
  expect(JSON.parse(localStorage.getItem(KEY) as string)).toEqual({ size: 21, group: "none" });
});

it("goes over to another key at once, and leaves the values of the one before alone", () => {
  const stored = (key: string) => JSON.parse(localStorage.getItem(`simplepaperless.${key}`) as string);
  localStorage.setItem("simplepaperless.of.1", '{"size":1}');
  localStorage.setItem("simplepaperless.of.2", '{"size":2,"group":"tag"}');
  const seen: [string, number][] = [];
  const { result, rerender } = renderHook(
    ({ key }) => {
      const prefs = usePrefs(key, DEFAULTS, validate);
      useEffect(() => void seen.push([key, prefs[0].size]));
      return prefs;
    },
    { initialProps: { key: "of.1" } },
  );
  const updateFirst = result.current[1];
  rerender({ key: "of.2" });
  expect(result.current[0]).toEqual({ size: 2, group: "tag" });
  expect(seen).not.toContainEqual(["of.2", 1]);

  act(() => result.current[1](({ size }) => ({ size: size + 10 })));
  expect(result.current[0]).toEqual({ size: 12, group: "tag" });
  expect(stored("of.2")).toEqual({ size: 12, group: "tag" });
  expect(stored("of.1")).toEqual({ size: 1 });

  // What was started under the first key ends there.
  act(() => updateFirst({ group: "tag" }));
  expect(stored("of.1")).toEqual({ size: 1, group: "tag" });
  expect(result.current[0].size).toBe(12);
});

it("still works when storage is blocked", () => {
  const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  const { result } = mount();
  act(() => result.current[1]({ size: 3 }));
  expect(result.current[0].size).toBe(3);
  spy.mockRestore();
});
