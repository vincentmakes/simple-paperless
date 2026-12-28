import { screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { makeStoragePath } from "@/test/fixtures";
import { renderWithProviders, type RenderOptions } from "@/test/render";
import { filterParams, parseFilters, type DocumentFilters } from "../filters";
import { REFERENCE } from "../testRows";
import FilterSidebar from "./FilterSidebar";

/** The "Storage path" section, as a list and as folders. The filters go through the address, as in the app. */
let address: string;
function Harness({ nested }: { nested: boolean }) {
  const [search, setSearch] = useState(address);
  const [checked, setChecked] = useState(nested);
  const filters: DocumentFilters = parseFilters(new URLSearchParams(search));
  return (
    <FilterSidebar
      filters={filters}
      onChange={(next) => {
        address = filterParams(next);
        setSearch(address);
      }}
      open
      onOpenChange={() => {}}
      openSections={["storagePath"]}
      onOpenSectionsChange={() => {}}
      onClearAll={() => {}}
      tab="filters"
      onTabChange={() => {}}
      columns={{ order: [], hidden: [], onHiddenChange: () => {}, onReset: null }}
      views={null}
      nestings={[{ axis: "storage_path", label: "Show as folders", hint: "Made from the names.", checked, onChange: setChecked }]}
    />
  );
}
function setup(nested: boolean, search = "", options: RenderOptions = {}) {
  address = search;
  return renderWithProviders(<Harness nested={nested} />, { reference: REFERENCE, ...options });
}
const box = (name: string | RegExp) => screen.getByRole("checkbox", { name });
const names = () =>
  screen.getAllByRole("checkbox").map((input) => input.getAttribute("aria-label")!.replace(/, (\d+) documents?$/, " $1"));

it("lists the full names, with their counts", async () => {
  const { user } = setup(false);
  expect(names()).toEqual(["No storage path", "Finance/Bank 3", "Finance/Taxes 5", "Home 1", "Home/Contracts 2"]);
  await user.click(box(/^Finance\/Taxes/));
  await user.click(box(/^Home,/));
  expect(address).toBe("storage_paths=12,13");
  await user.click(box("No storage path"));
  expect(address).toBe("no_storage_path=true");
  await user.click(box(/^Home,/));
  expect(address).toBe("storage_paths=13");
});

it("turns from folders into a list and back", async () => {
  const { user } = setup(true);
  const toggle = screen.getByRole("button", { name: "Show as folders" });
  expect(toggle).toHaveAttribute("aria-pressed", "true");
  expect(names()).toEqual(["No storage path", "Finance 8", "Home 3"]);
  await user.click(toggle);
  expect(toggle).toHaveAttribute("aria-pressed", "false");
  expect(names()).toContain("Finance/Bank 3");
  await user.click(toggle);
  expect(names()).toEqual(["No storage path", "Finance 8", "Home 3"]);
});

describe("as folders", () => {
  it("ticks all storage paths below a folder, and unticks them", async () => {
    const { user } = setup(true, "inbox=true");
    await user.click(box(/^Finance,/));
    expect(address).toBe("storage_paths=11,12&inbox=true");
    expect(box(/^Finance,/)).toBeChecked();
    await user.click(box(/^Finance,/));
    expect(address).toBe("inbox=true");
  });

  it("half ticks a folder of which a part is selected, and shows which", async () => {
    const { user } = setup(true, "storage_paths=11");
    // Opened by itself, because it is not all of it.
    expect(await screen.findByRole("checkbox", { name: /^Finance\/Bank/ })).toBeChecked();
    expect(box(/^Finance,/)).not.toBeChecked();
    expect(box(/^Finance,/)).toHaveAttribute("data-indeterminate", "true");
    expect(box(/^Home,/)).toHaveAttribute("data-indeterminate", "false");
    // A click on a half ticked folder takes the rest as well, and leaves it open.
    await user.click(box(/^Finance,/));
    expect(address).toBe("storage_paths=11,12");
    expect(box(/^Finance\/Taxes/)).toBeChecked();
    await user.click(box(/^Finance\/Bank/));
    expect(address).toBe("storage_paths=12");
  });

  it("has a line for what is directly in a folder", async () => {
    const { user } = setup(true);
    await user.click(screen.getByRole("button", { name: "Expand Home" }));
    expect(screen.getByRole("button", { name: "Collapse Home" })).toHaveAttribute("aria-expanded", "true");
    expect(names()).toEqual([
      "No storage path", "Finance 8", "Home 3", "Directly in Home 1", "Home/Contracts 2",
    ]);
    await user.click(box(/^Directly in Home/));
    expect(address).toBe("storage_paths=13");
    expect(box(/^Home,/)).toHaveAttribute("data-indeterminate", "true");
  });

  it("asks for storage paths or for none, never for both", async () => {
    const { user } = setup(true, "storage_paths=11");
    await user.click(box("No storage path"));
    expect(address).toBe("no_storage_path=true");
    await user.click(box(/^Finance,/));
    expect(address).toBe("storage_paths=11,12");
  });

  it("searches with the way to each match open", async () => {
    const storagePaths = [
      ...Array.from({ length: 10 }, (_, i) => makeStoragePath(20 + i, `Archive ${i}`)),
      makeStoragePath(1, "Work/Travel/Receipts"),
      makeStoragePath(2, "Work/Invoices"),
    ];
    const { user } = setup(true, "", { reference: { storagePaths } });
    // Eleven at the top level: cut short like any long list.
    expect(names()).toHaveLength(1 + 8);
    const find = screen.getByRole("textbox", { name: "Find a storage path" });
    await user.type(find, "receipts");
    // A folder counts what a tick on it selects: what the search shows of it.
    expect(names()).toEqual(["Work 3", "Work/Travel 3", "Work/Travel/Receipts 3"]);
    await user.clear(find);
    await user.type(find, "travel/re");
    expect(names()).toContain("Work/Travel/Receipts 3");
    await user.type(find, "x");
    expect(screen.getByText("Nothing found")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Clear search" }));
    await user.click(screen.getByRole("button", { name: "Show all 11" }));
    await waitFor(() => expect(names()).toHaveLength(1 + 11));
  });

  it("ticks only what a search shows of a folder", async () => {
    const storagePaths = [
      ...Array.from({ length: 10 }, (_, i) => makeStoragePath(20 + i, `Archive ${i}`)),
      makeStoragePath(1, "Finance/Bank"),
      makeStoragePath(2, "Finance/Insurance"),
      makeStoragePath(3, "Finance/Taxes"),
    ];
    const { user } = setup(true, "storage_paths=1", { reference: { storagePaths } });
    await user.type(screen.getByRole("textbox", { name: "Find a storage path" }), "tax");
    // Bank is ticked, but not in sight.
    expect(box(/^Finance,/)).toHaveAttribute("data-indeterminate", "false");
    await user.click(box(/^Finance,/));
    expect(address).toBe("storage_paths=1,3");
    expect(box(/^Finance,/)).toBeChecked();
    await user.click(box(/^Finance,/));
    expect(address).toBe("storage_paths=1");
    // A folder that was looked for by its own name is all of it.
    await user.clear(screen.getByRole("textbox", { name: "Find a storage path" }));
    await user.type(screen.getByRole("textbox", { name: "Find a storage path" }), "finan");
    await user.click(box(/^Finance,/));
    expect(address).toBe("storage_paths=1,2,3");
  });
});

it("is absent without the permission", () => {
  setup(true, "", { bootstrap: { permissions: ["view_document", "view_tag"] } });
  expect(screen.queryByRole("button", { name: "Storage path" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Show as folders" })).not.toBeInTheDocument();
});
