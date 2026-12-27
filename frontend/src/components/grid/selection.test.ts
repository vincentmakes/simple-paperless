import { checkState, createSelectionStore, isUserSelection, selectionFromNodes } from "./selection";

const node = (id: number, selected: boolean, group = false) => ({
  data: { id, ...(group && { __group: {} }) },
  isSelected: () => selected,
});

describe("createSelectionStore", () => {
  it("counts an id once and tells listeners about real changes only", () => {
    const store = createSelectionStore();
    const listener = vi.fn();
    const stop = store.subscribe(listener);
    store.toggle([1, 2, 1], true);
    expect([...store.get()]).toEqual([1, 2]);
    store.set([2, 1]);
    expect(listener).toHaveBeenCalledTimes(1);
    store.toggle([1], false);
    expect([...store.get()]).toEqual([2]);
    stop();
    store.clear();
    expect(store.get().size).toBe(0);
    expect(listener).toHaveBeenCalledTimes(2);
  });
});

it("checkState tells none, some and all apart", () => {
  const selected = new Set([1, 2]);
  expect(checkState([], selected)).toBe("none");
  expect(checkState([3], selected)).toBe("none");
  expect(checkState([1, 3], selected)).toBe("some");
  expect(checkState([1, 2], selected)).toBe("all");
});

describe("selectionFromNodes", () => {
  it("lets the changed instance decide for its siblings", () => {
    expect([...selectionFromNodes([node(1, true), node(1, false)], new Set())]).toEqual([1]);
    expect([...selectionFromNodes([node(1, true), node(1, false)], new Set([1]))]).toEqual([]);
  });

  it("keeps what is not on screen and ignores group headers", () => {
    const next = selectionFromNodes([node(5, true, true), node(2, true)], new Set([7]));
    expect([...next]).toEqual([7, 2]);
  });
});

it("tells the user's ticks from the grid's own", () => {
  expect(isUserSelection("checkboxSelected")).toBe(true);
  expect(isUserSelection("api")).toBe(false);
  expect(isUserSelection("rowDataChanged")).toBe(false);
});
