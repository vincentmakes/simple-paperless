import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { useState, type ReactNode } from "react";
import { makeTag } from "@/test/fixtures";
import { renderWithProviders, type RenderOptions } from "@/test/render";
import { COLUMN_IDS, DEFAULT_PREFS, type ColumnId } from "../prefs";
import { clearFilters, NO_FILTERS, type DocumentFilters } from "../filters";
import { REFERENCE } from "../testRows";
import FilterSidebar from "./FilterSidebar";

const onChange = vi.fn<(filters: DocumentFilters) => void>();

function Harness({ initial, views }: { initial: DocumentFilters; views: ReactNode }) {
  const [filters, setFilters] = useState(initial);
  const [open, setOpen] = useState(true);
  const [sections, setSections] = useState(DEFAULT_PREFS.openSections);
  const [tab, setTab] = useState(DEFAULT_PREFS.sidebarTab);
  const [hidden, setHidden] = useState<ColumnId[]>([]);
  const change = (next: DocumentFilters) => {
    onChange(next);
    setFilters(next);
  };
  return (
    <FilterSidebar
      filters={filters}
      onChange={change}
      onClearAll={() => change(clearFilters(filters))}
      tab={tab}
      onTabChange={setTab}
      columns={{
        order: COLUMN_IDS,
        hidden,
        onHiddenChange: setHidden,
        onReset: hidden.length ? () => setHidden([]) : null,
      }}
      views={views}
      open={open}
      onOpenChange={setOpen}
      openSections={sections}
      onOpenSectionsChange={setSections}
    />
  );
}
const setup = (
  initial: Partial<DocumentFilters> = {},
  options: RenderOptions = {},
  views: ReactNode = <p>My views</p>,
) => {
  onChange.mockClear();
  return renderWithProviders(<Harness initial={{ ...NO_FILTERS, ...initial }} views={views} />, {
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

describe("recently added", () => {
  const sections = () =>
    screen
      .getAllByRole("button")
      .filter((button) => button.hasAttribute("aria-expanded") && button.closest("section"))
      .map((button) => button.textContent);
  const period = (name: string) =>
    within(screen.getByRole("group", { name: "Added in the last" })).getByRole("button", { name });

  it("comes right after the inbox", () => {
    setup();
    expect(sections().slice(0, 3)).toEqual(["Inbox", "Recently added", "Tags"]);
  });

  it("does not depend on a permission, as the inbox does", () => {
    setup({}, { bootstrap: { permissions: ["view_document"] } });
    expect(sections()[0]).toBe("Recently added");
    expect(period("7 days")).toBeInTheDocument();
  });

  it("sets a period in place of a range, and clears it with a second tap", async () => {
    const { user } = setup({ added_from: "2026-01-01", added_to: "2026-02-01" });
    await user.click(period("7 days"));
    expect(last()).toEqual({ ...NO_FILTERS, added_days: 7 });
    expect(period("7 days")).toHaveAttribute("aria-pressed", "true");
    await user.click(period("1 day"));
    expect(last()).toEqual({ ...NO_FILTERS, added_days: 1 });
    expect(period("7 days")).toHaveAttribute("aria-pressed", "false");
    await user.click(period("1 day"));
    expect(last()).toEqual(NO_FILTERS);
  });

  it("gives way to a date under Added, but not to a field that is emptied", async () => {
    const { user } = setup({ added_days: 30 });
    await user.click(screen.getByRole("button", { name: "Added" }));
    const from = await screen.findByLabelText("Added: From");
    fireEvent.change(from, { target: { value: "0202-01-05" } });
    fireEvent.change(from, { target: { value: "" } });
    expect(last()).toEqual({ ...NO_FILTERS, added_days: 30 });
    fireEvent.change(from, { target: { value: "2026-01-05" } });
    expect(last()).toEqual({ ...NO_FILTERS, added_from: "2026-01-05" });
    expect(period("30 days")).toHaveAttribute("aria-pressed", "false");
  });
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
  await user.click(screen.getByRole("button", { name: "Hide sidebar" }));
  const rail = within(screen.getByRole("complementary", { name: "Filters, columns and views" }));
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

describe("the tabs", () => {
  const tab = (name: RegExp | string) => screen.getByRole("tab", { name });

  it("switches between filters, columns and views, also with the keyboard", async () => {
    const { user } = setup();
    expect(tab("Filters")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel", { name: "Filters" })).toHaveTextContent("No active filters");
    await user.click(tab("Views"));
    expect(await screen.findByRole("tabpanel", { name: "Views" })).toHaveTextContent("My views");
    expect(tab("Views")).toHaveAttribute("aria-controls", screen.getByRole("tabpanel").id);
    await user.keyboard("{ArrowLeft}{Enter}");
    expect(await screen.findByRole("tabpanel", { name: "Columns" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Tags" })).not.toBeInTheDocument();
  });

  it("marks the ones in which something is set", async () => {
    const { user } = setup({ tags_any: [2] });
    expect(tab("Filters, 1 active filter")).toBeInTheDocument();
    expect(screen.getByTestId("filters-mark")).toBeInTheDocument();
    await user.click(tab("Columns"));
    expect(screen.queryByTestId("columns-mark")).not.toBeInTheDocument();
    await user.click(await screen.findByRole("checkbox", { name: "ASN" }));
    expect(tab("Columns, changed")).toBeInTheDocument();
    await user.click(tab(/^Filters/));
    await user.click(await screen.findByRole("button", { name: "Clear all" }));
    expect(await screen.findByRole("tab", { name: "Filters" })).toBeInTheDocument();
    expect(screen.queryByTestId("filters-mark")).not.toBeInTheDocument();
  });

  it("opens from the rail on the filters, whatever was shown last", async () => {
    const { user } = setup();
    await user.click(tab("Columns"));
    await user.click(screen.getByRole("button", { name: "Hide sidebar" }));
    await user.click(screen.getByRole("button", { name: "Show filters" }));
    expect(await screen.findByRole("tab", { name: "Filters" })).toHaveAttribute("aria-selected", "true");
  });

  it("has none for views the user may not see", () => {
    setup({}, {}, null);
    expect(screen.getAllByRole("tab").map((node) => node.textContent)).toEqual(["Filters", "Columns"]);
  });
});
