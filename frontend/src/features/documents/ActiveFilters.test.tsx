import { screen } from "@testing-library/react";
import { renderWithProviders } from "@/test/render";
import ActiveFilters, { type ActiveFiltersProps } from "./ActiveFilters";
import { NO_FILTERS, type DocumentFilters } from "./filters";
import { REFERENCE } from "./testRows";

const onChange = vi.fn();
const onClearAll = vi.fn();
const setup = (
  filters: Partial<DocumentFilters>,
  nested = false,
  view?: ActiveFiltersProps["view"],
) => {
  onChange.mockClear();
  onClearAll.mockClear();
  return renderWithProviders(
    <ActiveFilters
      filters={{ ...NO_FILTERS, ...filters }}
      onChange={onChange}
      onClearAll={onClearAll}
      view={view}
      storagePathFolders={nested}
    />,
    { reference: REFERENCE },
  );
};

it("shows nothing without filters; a search is not one", () => {
  setup({ query: "bill" });
  expect(screen.queryByRole("group")).not.toBeInTheDocument();
});

it("names each filter and takes just that one away", async () => {
  const filters = { query: "bill", tags_any: [2, 3], tags_none: [1], correspondents: [4] };
  const { user } = setup(filters);
  expect(screen.getByText("Without Inbox")).toBeInTheDocument();
  expect(screen.getByText("Aqua Water")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Remove filter Bank" }));
  expect(onChange).toHaveBeenCalledWith({ ...NO_FILTERS, ...filters, tags_any: [3] });
});

it("has one control per chip, and none inside another", () => {
  setup({ inbox: true, tags_any: [2] });
  const names = screen.getAllByRole("button").map((button) => button.getAttribute("aria-label"));
  // The last one is "Clear all", named by its text.
  expect(names).toEqual(["Remove filter In the inbox", "Remove filter Bank", null]);
  expect(document.querySelector("button button, [role=button] button")).toBeNull();
});

it("shows a range as one chip", async () => {
  const { user } = setup({ created_from: "2025-01-01", created_to: "2025-12-31", added_from: "2026-01-02" });
  expect(screen.getByText("Created Jan 1, 2025 – Dec 31, 2025")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: /Remove filter Created/ }));
  expect(onChange.mock.calls[0][0]).toMatchObject({
    created_from: null,
    created_to: null,
    added_from: "2026-01-02",
  });
});

it.each([
  [1, "Added in the last day"],
  [7, "Added in the last 7 days"],
] as const)("names a period of %s in words", async (added_days, label) => {
  const { user } = setup({ inbox: true, added_days });
  expect(screen.getByText(label)).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: `Remove filter ${label}` }));
  expect(onChange).toHaveBeenCalledWith({ ...NO_FILTERS, inbox: true });
});

it("has a button for all of them", async () => {
  const { user } = setup({ query: "bill", inbox: true, no_document_type: true });
  await user.click(screen.getByRole("button", { name: "Clear all" }));
  expect(onClearAll).toHaveBeenCalledTimes(1);
  expect(onChange).not.toHaveBeenCalled();
});

describe("the open view", () => {
  it("comes first, also without a filter, and can be left", async () => {
    const onLeave = vi.fn();
    const { user } = setup({}, false, { name: "Taxes", changed: false, onLeave });
    expect(screen.getByRole("group")).toHaveTextContent(/^Taxes$/);
    expect(screen.queryByRole("button", { name: "Clear all" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Leave view Taxes" }));
    expect(onLeave).toHaveBeenCalledTimes(1);
  });

  it("says when the list differs from it", () => {
    setup({ tags_any: [2] }, false, { name: "Taxes", changed: true, onLeave: vi.fn() });
    expect(screen.getByRole("group")).toHaveTextContent("Taxes· changedBankClear all");
  });
});

describe("storage paths", () => {
  const removals = () =>
    screen.getAllByRole("button", { name: /^Remove filter/ }).map((b) => b.getAttribute("aria-label")!.slice(14));

  it("has a chip for each, by its full name", async () => {
    const { user } = setup({ storage_paths: [11, 12, 14] });
    expect(removals()).toEqual(["Finance/Bank", "Finance/Taxes", "Home/Contracts"]);
    await user.click(screen.getByRole("button", { name: "Remove filter Finance/Taxes" }));
    expect(onChange).toHaveBeenCalledWith({ ...NO_FILTERS, storage_paths: [11, 14] });
  });

  it("has one chip for a whole folder when they are shown as folders", async () => {
    const { user } = setup({ storage_paths: [11, 12, 14] }, true);
    expect(removals()).toEqual(["Finance", "Home/Contracts"]);
    await user.click(screen.getByRole("button", { name: "Remove filter Finance" }));
    expect(onChange).toHaveBeenCalledWith({ ...NO_FILTERS, storage_paths: [14] });
  });

  it("does not show the id of one that is hidden", async () => {
    const { user } = setup({ storage_paths: [11, 98, 99] }, true);
    expect(removals()).toEqual(["Finance/Bank", "Not visible to you"]);
    await user.click(screen.getByRole("button", { name: "Remove filter Not visible to you" }));
    expect(onChange).toHaveBeenCalledWith({ ...NO_FILTERS, storage_paths: [11] });
  });

  it("takes “No storage path” away", async () => {
    const { user } = setup({ no_storage_path: true });
    await user.click(screen.getByRole("button", { name: "Remove filter No storage path" }));
    expect(onChange).toHaveBeenCalledWith(NO_FILTERS);
  });
});
