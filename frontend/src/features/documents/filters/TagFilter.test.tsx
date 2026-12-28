import { screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { makeTag, NESTED_TAGS } from "@/test/fixtures";
import { renderWithProviders } from "@/test/render";
import { filterParams, parseFilters } from "../filters";
import FilterSidebar from "./FilterSidebar";

let address = "";
function Harness({ nested }: { nested: boolean }) {
  const [search, setSearch] = useState(address);
  return (
    <FilterSidebar
      filters={parseFilters(new URLSearchParams(search))}
      onChange={(next) => {
        address = filterParams(next);
        setSearch(address);
      }}
      open
      onOpenChange={() => {}}
      openSections={["tags"]}
      onOpenSectionsChange={() => {}}
      onClearAll={() => {}}
      tab="filters"
      onTabChange={() => {}}
      columns={{ order: [], hidden: [], onHiddenChange: () => {}, onReset: null }}
      views={null}
      nestings={[{ axis: "tags", label: "Show nested", hint: "In their parents.", checked: nested, onChange: () => {} }]}
    />
  );
}
function setup({ search = "", nested = true, tags = NESTED_TAGS } = {}) {
  address = search;
  return renderWithProviders(<Harness nested={nested} />, { reference: { tags } });
}
const names = () =>
  screen
    .getAllByRole("checkbox")
    .map((input) => input.getAttribute("aria-label")!.replace(/, (\d+) documents?$/, " $1"))
    .filter((name) => / \d+$/.test(name));

it("shows tags inside their parents, closed at first", async () => {
  const { user } = setup();
  expect(names()).toEqual(["Inbox 6", "Home 4", "Money 9"]);
  await user.click(screen.getByRole("button", { name: "Expand Money" }));
  expect(names()).toEqual(["Inbox 6", "Home 4", "Money 9", "Money › Bank 4", "Money › Taxes 5"]);
});

it("ticks a tag for itself alone, and shows no half tick", async () => {
  const { user } = setup();
  await user.click(screen.getByRole("button", { name: "Expand Money" }));
  await user.click(screen.getByRole("checkbox", { name: /^Money › Bank/ }));
  expect(address).toBe("tags_any=2");
  const money = screen.getByRole("checkbox", { name: /^Money,/ });
  expect(money).not.toBeChecked();
  expect(money).toHaveAttribute("data-indeterminate", "false");
  await user.click(money);
  expect(address).toBe("tags_any=2,20");
  expect(screen.getByRole("checkbox", { name: /^Money › Taxes/ })).not.toBeChecked();
});

it("opens the way to a tag that is ticked", async () => {
  setup({ search: "tags_all=22" });
  await waitFor(() => expect(names()).toContain("Money › Taxes › Tax 2025 2"));
  expect(screen.getByRole("checkbox", { name: /Tax 2025/ })).toBeChecked();
});

it("opens the way to what a search finds", async () => {
  const many = Array.from({ length: 6 }, (_, i) => makeTag(50 + i, `Other ${i}`));
  const { user } = setup({ tags: [...NESTED_TAGS, ...many] });
  await user.type(screen.getByLabelText("Find a tag"), "2025");
  expect(names()).toEqual(["Money 9", "Money › Taxes 5", "Money › Taxes › Tax 2025 2"]);
});

it("is the plain list when nesting is off", () => {
  setup({ nested: false });
  expect(names()).toEqual(["Inbox 6", "Bank 4", "Home 4", "Money 9", "Tax 2025 2", "Taxes 5"]);
  expect(screen.queryByRole("button", { name: /^Expand/ })).not.toBeInTheDocument();
});
