import { act, renderHook, waitFor } from "@testing-library/react";
import { api, ApiError } from "@/api/client";
import { useApiQuery } from "./useApiQuery";
import { useDebouncedValue } from "./useDebouncedValue";
import { useAbortableEffect, useLatestRequest } from "./useLatestRequest";

vi.mock("@/api/client", async (original) =>
  (await import("@/test/apiMock")).mockClient(original),
);
const get = vi.mocked(api.get);

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
const abortError = () => new DOMException("x", "AbortError");

beforeEach(() => {
  get.mockReset();
});

describe("useLatestRequest", () => {
  it("aborts and invalidates the predecessor and swallows its failure", async () => {
    const { result } = renderHook(() => useLatestRequest());
    const first = deferred<void>();
    let firstCtx!: { signal: AbortSignal; isCurrent: () => boolean };
    const firstRun = result.current.run((ctx) => {
      firstCtx = ctx;
      return first.promise;
    });
    let secondCurrent!: () => boolean;
    const secondRun = result.current.run(async (ctx) => {
      secondCurrent = ctx.isCurrent;
    });
    expect(firstCtx.signal.aborted).toBe(true);
    expect(firstCtx.isCurrent()).toBe(false);
    expect(secondCurrent()).toBe(true);
    first.reject(new Error("late"));
    await expect(firstRun).resolves.toBeUndefined();
    await secondRun;
  });

  it("rethrows a failure of the current run, but not an abort", async () => {
    const { result } = renderHook(() => useLatestRequest());
    await expect(result.current.run(() => Promise.reject(new Error("x")))).rejects.toThrow("x");
    await expect(result.current.run(() => Promise.reject(abortError()))).resolves.toBeUndefined();
  });

  it("is stable and invalidates on unmount", () => {
    const { result, rerender, unmount } = renderHook(() => useLatestRequest());
    const before = result.current;
    rerender();
    expect(result.current).toBe(before);
    let isCurrent!: () => boolean;
    void before.run((ctx) => {
      isCurrent = ctx.isCurrent;
      return new Promise(() => {});
    });
    unmount();
    expect(isCurrent()).toBe(false);
  });
});

it("useAbortableEffect re-runs on its dependencies and aborts the old run", () => {
  const signals: AbortSignal[] = [];
  const { rerender } = renderHook(
    ({ id }) =>
      useAbortableEffect(async ({ signal }) => {
        signals.push(signal);
        await new Promise(() => {});
      }, [id]),
    { initialProps: { id: 1 } },
  );
  rerender({ id: 1 });
  expect(signals).toHaveLength(1);
  rerender({ id: 2 });
  expect(signals.map((s) => s.aborted)).toEqual([true, false]);
});

describe("useApiQuery", () => {
  it("never lets an older answer overwrite a newer one", async () => {
    const [slow, fast] = [deferred<string>(), deferred<string>()];
    get.mockReturnValueOnce(slow.promise).mockReturnValueOnce(fast.promise);
    const { result, rerender } = renderHook(({ path }) => useApiQuery<string>(path), {
      initialProps: { path: "/a" },
    });
    rerender({ path: "/b" });
    await act(async () => fast.resolve("b"));
    expect(result.current).toMatchObject({ data: "b", loading: false });
    await act(async () => slow.resolve("a"));
    expect(result.current).toMatchObject({ data: "b", loading: false });
  });

  it("takes no answer to a request from before a refetch, not even at once", async () => {
    const [before, after] = [deferred<string>(), deferred<string>()];
    get.mockReturnValueOnce(before.promise).mockReturnValueOnce(after.promise);
    const { result } = renderHook(() => useApiQuery<string>("/a"));
    await act(async () => {
      result.current.refetch();
      // It arrives before React has rendered, and so before the second request.
      before.resolve("before");
    });
    expect(result.current).toMatchObject({ data: undefined, loading: true });
    await act(async () => after.resolve("after"));
    expect(result.current).toMatchObject({ data: "after", loading: false });
  });

  it("keeps the last data beside an error, and recovers on refetch", async () => {
    get.mockResolvedValueOnce([1, 2]);
    const { result } = renderHook(() =>
      useApiQuery<number[], number>("/a", { select: (raw) => raw.length }),
    );
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.data).toBe(2));
    get.mockRejectedValueOnce(new ApiError(502, "paperless_error", "x"));
    act(() => result.current.refetch());
    await waitFor(() => expect(result.current.error).toMatchObject({ code: "paperless_error" }));
    expect(result.current).toMatchObject({ data: 2, loading: false });
    get.mockResolvedValueOnce([1]);
    act(() => result.current.refetch());
    await waitFor(() => expect(result.current).toMatchObject({ data: 1, error: null }));
  });

  it("is idle without a path", async () => {
    get.mockResolvedValue("x");
    const { result, rerender } = renderHook(
      ({ path }: { path: string | null }) => useApiQuery<string>(path),
      { initialProps: { path: "/a" as string | null } },
    );
    await waitFor(() => expect(result.current.data).toBe("x"));
    rerender({ path: null });
    expect(result.current).toMatchObject({ data: undefined, loading: false, error: null });
    expect(get).toHaveBeenCalledTimes(1);
  });
});

it("useDebouncedValue settles after the pause and says so meanwhile", () => {
  vi.useFakeTimers();
  try {
    const { result, rerender } = renderHook(({ v }) => useDebouncedValue(v, 300), {
      initialProps: { v: "a" },
    });
    expect(result.current).toEqual(["a", false]);
    rerender({ v: "ab" });
    act(() => vi.advanceTimersByTime(200));
    rerender({ v: "abc" });
    act(() => vi.advanceTimersByTime(200));
    expect(result.current).toEqual(["a", true]);
    act(() => vi.advanceTimersByTime(100));
    expect(result.current).toEqual(["abc", false]);
  } finally {
    vi.useRealTimers();
  }
});
