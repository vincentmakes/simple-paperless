import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { makeTag } from "@/test/fixtures";
import { renderWithProviders, type RenderOptions } from "@/test/render";
import { DEFAULT_PREFS } from "../prefs";
import { NO_FILTERS, type DocumentFilters } from "../filters";
import { REFERENCE } from "../testRows";
import FilterSidebar from "./FilterSidebar";

const onChange = vi.fn<(filters: DocumentFilters) => void>();

function Harness({ initial }: { initial: DocumentFilters }) {
  const [filters, setFilters] = useState(initial);
  const [open, setOpen] = useState(true);
  const [sections, setSections] = useState(DEFAULT_PREFS.openSections);
  return (
    <FilterSidebar
      filters={filters}
      onChange={(next) => {
        onChange(next);
        setFilters(next);
      }}
      open={open}
      onOpenChange={setOpen}
      openSections={sections}
      onOpenSectionsChange={setSections}
    />
  );
}
const setup = (initial: Partial<DocumentFilters> = {}, options: RenderOptions = {}) => {
  onChange.mockClear();
  return renderWithProviders(<Harness initial={{ ...NO_FILTERS, ...initial }} />, {
    reference: REFERENCE,
    ...options,
  });
};
const last = () => onChange.mock.calls.at(-1)?.[0];

it("filters by tags, and moves them along when the mode changes", async () => {
  const { user } = setup();
  await user.click(screen.getByRole("checkbox", { name: /^Bank/ }));
  await user.click(screen.getByRole("checkbox", { name: /^Home/ }));
  expect(last()).toMatchObject({ tags_any: [2, 3] });
  await user.click(screen.getByRole("button", { name: "None of" }));
  expect(last()).toMatchObject({ tags_any: [], tags_none: [2, 3] });
  expect(screen.getByRole("checkbox", { name: /^Bank/ })).toBeChecked();
});

it("never asks for a tag and no tag at once", async () => {
  const { user } = setup({ tags_any: [2] });
  await user.click(screen.getByRole("switch", { name: "Untagged only" }));
  expect(last()).toMatchObject({ untagged: true, tags_any: [] });
  await user.click(screen.getByRole("checkbox", { name: /^Home/ }));
  expect(last()).toMatchObject({ untagged: false, tags_any: [3] });
});

it("filters the inbox, and documents without a correspondent", async () => {
  const { user } = setup({ correspondents: [4] });
  await user.click(screen.getByRole("switch", { name: "Only documents in the inbox" }));
  await user.click(screen.getByRole("checkbox", { name: "No correspondent" }));
  expect(last()).toMatchObject({ inbox: true, no_correspondent: true, correspondents: [] });
});

it("opens a section and sets a quick range, and clears just that section", async () => {
  const { user } = setup({ tags_any: [2] });
  await user.click(screen.getByRole("button", { name: "Created" }));
  await user.click(await screen.findByRole("button", { name: "Last year" }));
  const year = new Date().getFullYear() - 1;
  expect(last()).toMatchObject({ created_from: `${year}-01-01`, created_to: `${year}-12-31` });
  await user.click(screen.getByRole("button", { name: "Clear Created filters" }));
  expect(last()).toMatchObject({ created_from: null, created_to: null, tags_any: [2] });
});

it("passes a typed date on once it is one", async () => {
  const { user } = setup();
  await user.click(screen.getByRole("button", { name: "Added" }));
  const from = await screen.findByLabelText("Added: From");
  fireEvent.change(from, { target: { value: "0202-01-05" } });
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.change(from, { target: { value: "2026-01-05" } });
  expect(last()).toMatchObject({ added_from: "2026-01-05" });
});

it("cuts a long list short, but not what is ticked, and searches all of it", async () => {
  const tags = Array.from({ length: 14 }, (_, i) => makeTag(i + 1, `Tag ${String(i + 1).padStart(2, "0")}`));
  const { user } = setup({ tags_any: [13] }, { reference: { tags } });
  const boxes = () => screen.getAllByRole("checkbox", { name: /^Tag/ });
  expect(boxes()).toHaveLength(9);
  await user.type(screen.getByRole("textbox", { name: "Find a tag" }), "12");
  expect(boxes()).toHaveLength(1);
  await user.click(screen.getByRole("button", { name: "Clear search" }));
  await user.click(screen.getByRole("button", { name: "Show all 14" }));
  expect(boxes()).toHaveLength(14);
});

it("collapses to a rail that says how many filters are active", async () => {
  const { user } = setup({ tags_any: [2, 3], created_from: "2026-01-01", created_to: "2026-02-01" });
  await user.click(screen.getByRole("button", { name: "Hide filters" }));
  const rail = within(screen.getByRole("complementary", { name: "Filters" }));
  await user.click(rail.getByRole("button", { name: "Show filters, 3 active" }));
  await user.click(screen.getByRole("button", { name: "Clear all" }));
  await waitFor(() => expect(last()).toEqual(NO_FILTERS));
});

it("leaves out what the user may not see", () => {
  setup({}, { bootstrap: { permissions: ["view_document", "view_tag"] } });
  expect(screen.getByRole("button", { name: "Tags" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Correspondent" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Document type" })).not.toBeInTheDocument();
});
