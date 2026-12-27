import { screen } from "@testing-library/react";
import { renderWithProviders } from "@/test/render";
import ActiveFilters from "./ActiveFilters";
import { NO_FILTERS, type DocumentFilters } from "./filters";
import { REFERENCE } from "./testRows";

const onChange = vi.fn();
const setup = (filters: Partial<DocumentFilters>) => {
  onChange.mockClear();
  return renderWithProviders(
    <ActiveFilters filters={{ ...NO_FILTERS, ...filters }} onChange={onChange} />,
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

it("clears all of them but the search", async () => {
  const { user } = setup({ query: "bill", inbox: true, no_document_type: true });
  await user.click(screen.getByRole("button", { name: "Clear all" }));
  expect(onChange).toHaveBeenCalledWith({ ...NO_FILTERS, query: "bill" });
});
