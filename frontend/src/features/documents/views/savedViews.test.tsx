import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState, type ReactNode } from "react";
import { createMemoryRouter, RouterProvider, useLocation } from "react-router";
import { api, ApiError } from "@/api/client";
import RequireAuth from "@/features/auth/RequireAuth";
import { UploadProvider } from "@/features/upload/UploadProvider";
import type { AuthValue } from "@/hooks/useAuth";
import { appEvents } from "@/lib/appEvents";
import { ALL_PERMISSIONS, makeBootstrap, makeSavedView } from "@/test/fixtures";
import { setViewportWidth } from "@/test/matchMedia";
import { returnAfter } from "@/test/returnToApp";
import { makeAuth, makeReferenceData, Providers, renderWithProviders, type RenderOptions } from "@/test/render";
import type { DefaultView, Permission, SavedView, SavedViewInput, ViewDisplay } from "@/types";
import DocumentsPage from "../DocumentsPage";
import { DEFAULT_PREFS } from "../prefs";
import { makePage, makeRow, REFERENCE } from "../testRows";

vi.mock("@/api/client", async (original) => (await import("@/test/apiMock")).mockClient(original));
vi.mock("ag-grid-react", () => ({ AgGridReact: GridStub }));

/** Of the grid only what a view changes: the columns and their order. */
interface StubProps {
  rowData: { __group?: unknown }[];
  columnDefs: { colId: string; hide?: boolean; sort?: string | null; headerName?: string }[];
  onSortChanged: (event: unknown) => void;
}
function GridStub({ rowData, columnDefs, onSortChanged }: StubProps): ReactNode {
  const sorted = columnDefs.find((column) => column.sort);
  return (
    <div
      data-testid="grid"
      data-sort={sorted ? `${sorted.colId} ${sorted.sort}` : ""}
      data-groups={rowData.filter((row) => row.__group).length}
    >
      {columnDefs
        .filter((column) => !column.hide)
        .map(({ colId, headerName }) => (
          <button
            key={colId}
            onClick={() =>
              onSortChanged({ source: "uiColumnSorted", api: { getColumnState: () => [{ colId, sort: "asc" }] } })
            }
          >
            {`Sort by ${headerName}`}
          </button>
        ))}
    </div>
  );
}

const get = vi.mocked(api.get);
const post = vi.mocked(api.post);
const patch = vi.mocked(api.patch);
const put = vi.mocked(api.put);
const del = vi.mocked(api.delete);

const TAXES = makeSavedView(3, "Taxes", { filters: { tags_any: [2], query: "tax" }, ordering: "title" });
const HOME = makeSavedView(7, "Home", { filters: { tags_any: [3] }, ordering: "-added" });

/** What the server has. */
let stored: SavedView[];
const refuse = (fields: Record<string, string[]>) =>
  new ApiError(400, "upstream_validation", "Refused", fields);

beforeEach(() => {
  stored = [HOME, TAXES];
  get.mockReset().mockImplementation(async (path) => {
    if (path === "/saved-views") return { count: stored.length, results: [...stored] };
    return makePage([makeRow(1, { title: "Water bill", tags: [2, 3] })]);
  });
  post.mockReset().mockImplementation(async (_path, body) => {
    const view = { ...makeSavedView(9, ""), ...(body as SavedViewInput) } as SavedView;
    stored = [...stored, view];
    return view;
  });
  patch.mockReset().mockImplementation(async (path, body) => {
    const id = Number(String(path).split("/").at(-1));
    stored = stored.map((view) => (view.id === id ? { ...view, ...(body as Partial<SavedView>) } : view));
    const { display: _, ...answer } = stored.find((view) => view.id === id)!;
    return answer;
  });
  // The gateway: the look comes with the list from then on, and not with the other answers.
  put.mockReset().mockImplementation(async (path, body) => {
    if (path === "/saved-views/default") {
      const { view: id } = body as DefaultView;
      stored = stored.map(({ is_default: _, ...view }) => (view.id === id ? { ...view, is_default: true } : view));
      return body;
    }
    const id = Number(String(path).split("/").at(-2));
    stored = stored.map((view) => (view.id === id ? { ...view, display: body as ViewDisplay } : view));
    return body;
  });
  del.mockReset().mockImplementation(async (path) => {
    stored = stored.filter((view) => !String(path).endsWith(`/${view.id}`));
  });
});

/**
 * The address that is on screen. The router has a new one before the page is
 * rendered for it: a test that waits for the router's reads the page too early.
 */
const Address = () => <output data-testid="address">{useLocation().search}</output>;

/** The page can be left. */
function Pages() {
  const [left, setLeft] = useState(false);
  return (
    <>
      <button onClick={() => setLeft(!left)}>Another page</button>
      {!left && <DocumentsPage />}
    </>
  );
}

const setup = (search = "", without: Permission[] = [], userId = 3, auth: RenderOptions["auth"] = {}) => {
  const view = renderWithProviders(
    <UploadProvider>
      <Pages />
      <Address />
    </UploadProvider>,
    {
      route: `/documents${search}`,
      reference: REFERENCE,
      auth,
      bootstrap: {
        user: { ...makeBootstrap().user, id: userId },
        permissions: ALL_PERMISSIONS.filter((p) => !without.includes(p)),
      },
    },
  );
  return { ...view, search: () => screen.getByTestId("address").textContent };
};
type Setup = ReturnType<typeof setup>;
const openTab = async ({ user }: Setup) => user.click(await screen.findByRole("tab", { name: "Views" }));
const viewButton = (name: string) => screen.findByRole("button", { name: new RegExp(`^${name}`) });
const grid = () => screen.findByTestId("grid");
const chips = () => screen.getByRole("group", { name: "Active filters" });
/** Until a dialog has faded out, the page behind it is hidden from every query by role. */
const dialogGone = () =>
  waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });
const menuItem = async ({ user }: Setup, view: string, item: string) => {
  await user.click(await screen.findByRole("button", { name: `Actions for ${view}` }));
  await user.click(await screen.findByRole("menuitem", { name: item }));
};

describe("the list", () => {
  it("shows that it is loading, and then the views", async () => {
    let answer = (_: unknown) => {};
    get.mockImplementation((path) =>
      path === "/saved-views" ? new Promise((resolve) => (answer = resolve)) : Promise.resolve(makePage([makeRow(1)])),
    );
    const page = setup();
    await openTab(page);
    expect(await screen.findByRole("progressbar", { name: "Loading…" })).toBeInTheDocument();
    answer({ count: 1, results: [TAXES] });
    const list = await screen.findByRole("list", { name: "Saved views" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);
    expect(within(list).getByRole("button", { name: "Taxes" })).not.toHaveAttribute("aria-current");
  });

  it("has what was saved elsewhere when the user comes back to the app", async () => {
    const page = setup();
    await openTab(page);
    const list = await screen.findByRole("list", { name: "Saved views" });
    stored = [HOME, TAXES, makeSavedView(12, "From the phone")];
    returnAfter(31_000);
    vi.restoreAllMocks();
    expect(await within(list).findByRole("button", { name: "From the phone" })).toBeInTheDocument();
  });

  it("stays without a word when it cannot be loaded on a return", async () => {
    const page = setup();
    await openTab(page);
    const list = await screen.findByRole("list", { name: "Saved views" });
    get.mockClear().mockRejectedValue(new ApiError(0, "network_error", "x"));
    returnAfter(31_000);
    vi.restoreAllMocks();
    await act(async () => {});
    expect(get).toHaveBeenCalledWith("/saved-views", expect.anything());
    expect(list).toBeInTheDocument();
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("explains itself while it is empty, and offers to save the first", async () => {
    stored = [];
    const page = setup();
    await openTab(page);
    expect(await screen.findByText("No saved views")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save current view" })).toBeInTheDocument();
  });

  it("offers another try when it failed to load", async () => {
    const answer = get.getMockImplementation()!;
    get.mockImplementation(async (path, options) => {
      if (path === "/saved-views") throw new ApiError(502, "upstream_unreachable", "No");
      return answer(path, options);
    });
    const page = setup("?tags_any=3&view=7");
    await openTab(page);
    const retry = await screen.findByRole("button", { name: "Try again" });
    // Nobody knows whether the view is gone.
    expect(page.search()).toBe("?tags_any=3&view=7");
    get.mockImplementation(answer);
    await page.user.click(retry);
    expect(await viewButton("Home")).toHaveAttribute("aria-current", "true");
  });

  it("marks what is somebody else's and what is only partly shown", async () => {
    stored = [
      makeSavedView(1, "Mine"),
      makeSavedView(2, "Nobody's", { owner: null }),
      makeSavedView(4, "Theirs", { owner: 8 }),
      makeSavedView(5, "Both", { owner: 8, unsupported: 2 }),
    ];
    const page = setup();
    await openTab(page);
    await viewButton("Mine");
    expect(screen.getAllByRole("listitem").map((node) => node.textContent)).toEqual([
      "Mine",
      "Nobody's",
      "TheirsShared",
      "BothShared · Partly shown",
    ]);
  });
});

describe("opening a view", () => {
  it("puts its search, filters and order on the list, and its id into the address", async () => {
    const page = setup("?tags_any=1&correspondents=4");
    await openTab(page);
    await page.user.click(await viewButton("Taxes"));
    await waitFor(() => expect(page.search()).toBe("?query=tax&tags_any=2&view=3"));
    expect(await grid()).toHaveAttribute("data-sort", "title asc");
    expect(await viewButton("Taxes")).toHaveAttribute("aria-current", "true");
    expect(await viewButton("Home")).not.toHaveAttribute("aria-current");
    expect(chips()).toHaveTextContent(/^Taxes/);
    expect(screen.queryByText("The list differs from this view.")).not.toBeInTheDocument();
    // The parameter is ours: the gateway refuses what it does not know.
    const lists = get.mock.calls.map(([path]) => path).filter((path) => path.startsWith("/documents?"));
    expect(lists.at(-1)).toContain("tags_any=2");
    expect(lists.join()).not.toContain("view=");
  });

  it("opens the one in the address, and leaves the usual order alone", async () => {
    const page = setup("?tags_any=3&view=7");
    await waitFor(async () => expect(await grid()).toHaveAttribute("data-sort", "added desc"));
    await page.user.click(screen.getByRole("button", { name: "Leave view Home" }));
    await waitFor(() => expect(page.search()).toBe("?tags_any=3"));
    expect(await grid()).toHaveAttribute("data-sort", "created desc");
  });

  it("leaves it with Clear all, which takes its filters too", async () => {
    const page = setup("?tags_any=3&view=7");
    await screen.findByRole("button", { name: "Leave view Home" });
    await page.user.click(within(chips()).getByRole("button", { name: "Clear all" }));
    await waitFor(() => expect(page.search()).toBe(""));
  });

  it("forgets one that is not there any more, and keeps its filters", async () => {
    const page = setup("?tags_any=3&view=99");
    await waitFor(() => expect(page.search()).toBe("?tags_any=3"));
    expect(screen.queryByRole("button", { name: /^Leave view/ })).not.toBeInTheDocument();
  });
});

describe("a view that was changed", () => {
  const change = async (page: Setup) => {
    await openTab(page);
    await screen.findByRole("button", { name: "Leave view Home" });
    await page.user.click(await screen.findByRole("button", { name: "Sort by Title" }));
    await screen.findByText("The list differs from this view.");
  };

  it("says so, and goes back", async () => {
    const page = setup("?tags_any=3&view=7");
    await change(page);
    expect(chips()).toHaveTextContent(/^Home· changed/);
    await page.user.click(screen.getByRole("button", { name: "Reset" }));
    await waitFor(async () => expect(await grid()).toHaveAttribute("data-sort", "added desc"));
    expect(screen.queryByText("The list differs from this view.")).not.toBeInTheDocument();
    expect(patch).not.toHaveBeenCalled();
  });

  it("is changed by a filter too, and stays open", async () => {
    const page = setup("?tags_any=3&correspondents=4&view=7");
    await openTab(page);
    expect(await screen.findByText("The list differs from this view.")).toBeInTheDocument();
    await page.user.click(screen.getByRole("button", { name: "Reset" }));
    await waitFor(() => expect(page.search()).toBe("?tags_any=3&view=7"));
  });

  it("takes over the list with Update: filters and order, but not the name", async () => {
    const page = setup("?tags_any=3&correspondents=4&view=7");
    await change(page);
    await page.user.click(screen.getByRole("button", { name: "Update" }));
    expect(await screen.findByText("View updated")).toBeInTheDocument();
    expect(patch).toHaveBeenCalledWith("/saved-views/7", {
      filters: { tags_any: [3], correspondents: [4] },
      ordering: "title",
    });
    await waitFor(() => expect(screen.queryByText("The list differs from this view.")).not.toBeInTheDocument());
    expect(page.search()).toBe("?tags_any=3&correspondents=4&view=7");
  });

  it("sends the order also when only a filter was changed", async () => {
    const page = setup("?tags_any=2&view=7");
    await openTab(page);
    await page.user.click(await screen.findByRole("button", { name: "Update" }));
    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith("/saved-views/7", { filters: { tags_any: [2] }, ordering: "-added" }),
    );
  });

  it("leaves an order that this app does not know as it is", async () => {
    stored = [{ ...HOME, ordering: null }];
    const page = setup("?tags_any=2&view=7");
    await openTab(page);
    await page.user.click(await screen.findByRole("button", { name: "Update" }));
    await waitFor(() => expect(patch).toHaveBeenCalledWith("/saved-views/7", { filters: { tags_any: [2] } }));
  });

  it("cannot take over an order that no view can have", async () => {
    const page = setup("?tags_any=3&view=7");
    await openTab(page);
    await screen.findByRole("button", { name: "Leave view Home" });
    await page.user.click(await screen.findByRole("button", { name: "Sort by Tags" }));
    expect(await screen.findByText(/^The list differs from this view\. Its order cannot be saved/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Update" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reset" })).toBeInTheDocument();
  });

  it("explains a refusal of its filters", async () => {
    patch.mockRejectedValue(refuse({ inbox: ["…"] }));
    const page = setup("?inbox=true&tags_any=2&view=7");
    await openTab(page);
    await page.user.click(await screen.findByRole("button", { name: "Update" }));
    expect(await screen.findByText(/^The inbox filter cannot be saved together with/)).toBeInTheDocument();
    expect(screen.getByText("The list differs from this view.")).toBeInTheDocument();
  });

  it("refuses to keep “Recently added”, and sends nothing", async () => {
    const page = setup("?tags_any=3&added_days=7&view=7");
    await openTab(page);
    await page.user.click(await screen.findByRole("button", { name: "Update" }));
    expect(await screen.findByText(/^A view cannot keep “Recently added”/)).toBeInTheDocument();
    expect(patch).not.toHaveBeenCalled();
    expect(page.search()).toBe("?tags_any=3&added_days=7&view=7");

    // Nothing is left behind that would block the next try.
    await page.user.click(screen.getByRole("button", { name: "Remove filter Added in the last 7 days" }));
    await page.user.click(await screen.findByRole("button", { name: "Sort by Title" }));
    await page.user.click(await screen.findByRole("button", { name: "Update" }));
    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith("/saved-views/7", { filters: { tags_any: [3] }, ordering: "title" }),
    );
  });

  it("learns from the server that the view is gone", async () => {
    const page = setup("?tags_any=2&view=7");
    await openTab(page);
    const update = await screen.findByRole("button", { name: "Update" });
    stored = [TAXES];
    patch.mockRejectedValue(new ApiError(404, "not_found", "Gone"));
    await page.user.click(update);
    await waitFor(() => expect(page.search()).toBe("?tags_any=2"));
    expect(screen.queryByRole("button", { name: "Home" })).not.toBeInTheDocument();
  });
});

describe("saving a view", () => {
  const openDialog = async (page: Setup) => {
    await openTab(page);
    await page.user.click(await screen.findByRole("button", { name: "Save current view" }));
    return within(await screen.findByRole("dialog", { name: "Save current view" }));
  };

  it("sends what is on screen, and opens it", async () => {
    const page = setup("?query=water&tags_any=3");
    await page.user.click(await screen.findByRole("button", { name: "Sort by Created" }));
    const dialog = await openDialog(page);
    await page.user.type(dialog.getByRole("textbox", { name: "Name" }), " Water {Enter}");
    expect(await screen.findByText("“Water” saved")).toBeInTheDocument();
    expect(post).toHaveBeenCalledWith("/saved-views", {
      name: "Water",
      filters: { query: "water", tags_any: [3] },
      ordering: "created",
    });
    await waitFor(() => expect(page.search()).toBe("?query=water&tags_any=3&view=9"));
    await dialogGone();
    expect(await screen.findByRole("button", { name: "Leave view Water" })).toBeInTheDocument();
    expect(screen.queryByText("The list differs from this view.")).not.toBeInTheDocument();
  });

  it("sends an order in any case, and says when it is not the one on screen", async () => {
    const page = setup("?query=water");
    const dialog = await openDialog(page);
    expect(dialog.getByText(/^It cannot keep the order the list has now/)).toBeInTheDocument();
    await page.user.type(dialog.getByRole("textbox", { name: "Name" }), "Water{Enter}");
    await waitFor(() => expect(post).toHaveBeenCalledWith("/saved-views", expect.objectContaining({ ordering: "-created" })));
  });

  it("compares with what came back: the inbox is saved as its tags", async () => {
    post.mockImplementation(async (_path, body) => {
      const view = makeSavedView(9, (body as SavedViewInput).name, { filters: { tags_any: [1] } });
      stored = [...stored, view];
      return view;
    });
    const page = setup("?inbox=true");
    const dialog = await openDialog(page);
    await page.user.type(dialog.getByRole("textbox", { name: "Name" }), "New{Enter}");
    await waitFor(() => expect(page.search()).toBe("?tags_any=1&view=9"));
    await dialogGone();
    expect(await viewButton("New")).toHaveAttribute("aria-current", "true");
    expect(screen.queryByText("The list differs from this view.")).not.toBeInTheDocument();
  });

  it("wants a name that is not too long, and shows what is wrong with it at the field", async () => {
    const page = setup();
    const dialog = await openDialog(page);
    const name = dialog.getByRole("textbox", { name: "Name" });
    await page.user.click(dialog.getByRole("button", { name: "Save" }));
    expect(name).toHaveAccessibleDescription("Enter a name.");
    await page.user.click(name);
    await page.user.paste("x".repeat(129));
    await page.user.click(dialog.getByRole("button", { name: "Save" }));
    expect(name).toHaveAccessibleDescription("Use at most 128 characters.");
    expect(post).not.toHaveBeenCalled();
    post.mockRejectedValue(refuse({ name: ["This name is already in use."] }));
    await page.user.clear(name);
    await page.user.type(name, "Taxes{Enter}");
    await waitFor(() => expect(name).toHaveAccessibleDescription("This name is already in use."));
    expect(name).toHaveValue("Taxes");
  });

  it.each([
    ["a search that is too long", "?query=x", { query: ["…"] }, /^A view can keep a search of at most 255 characters/],
    ["the inbox with other tags", "?inbox=true&tags_any=2", { inbox: ["…"] }, /^The inbox filter cannot be saved together/],
    ["an inbox without a tag", "?inbox=true", { inbox: ["…"] }, /^There is no inbox tag in Paperless-ngx/],
  ])("explains %s in the dialog", async (_, search, fields, message) => {
    post.mockRejectedValue(refuse(fields));
    const page = setup(search);
    const dialog = await openDialog(page);
    await page.user.type(dialog.getByRole("textbox", { name: "Name" }), "Mine{Enter}");
    expect(await dialog.findByRole("alert")).toHaveTextContent(message);
    expect(dialog.getByRole("textbox", { name: "Name" })).toHaveValue("Mine");
    expect(page.search()).toBe(search);
  });

  it("refuses to keep “Recently added” in the dialog, and sends nothing", async () => {
    const page = setup("?tags_any=3&added_days=30");
    const dialog = await openDialog(page);
    await page.user.type(dialog.getByRole("textbox", { name: "Name" }), "Mine{Enter}");
    expect(await dialog.findByRole("alert")).toHaveTextContent(/^A view cannot keep “Recently added”/);
    expect(dialog.getByRole("textbox", { name: "Name" })).toHaveValue("Mine");
    expect(dialog.getByRole("button", { name: "Save" })).toBeEnabled();
    expect(post).not.toHaveBeenCalled();
  });

  it("shows any other error in the dialog as well", async () => {
    post.mockRejectedValue(new ApiError(403, "permission_denied", "No"));
    const page = setup();
    const dialog = await openDialog(page);
    await page.user.type(dialog.getByRole("textbox", { name: "Name" }), "Mine{Enter}");
    expect(await dialog.findByRole("alert")).toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "Save" })).toBeEnabled();
  });
});

describe("renaming and deleting", () => {
  it("renames a view, and sends nothing but the name", async () => {
    const page = setup("?tags_any=2&view=7");
    await openTab(page);
    await menuItem(page, "Home", "Rename");
    const dialog = within(await screen.findByRole("dialog", { name: "Rename view" }));
    const name = dialog.getByRole("textbox", { name: "Name" });
    expect(name).toHaveValue("Home");
    await page.user.clear(name);
    await page.user.type(name, "House{Enter}");
    expect(await screen.findByText("View renamed")).toBeInTheDocument();
    expect(patch).toHaveBeenCalledWith("/saved-views/7", { name: "House" });
    await dialogGone();
    expect(await screen.findByRole("button", { name: "Leave view House" })).toBeInTheDocument();
    // It was changed before, and is still.
    expect(page.search()).toBe("?tags_any=2&view=7");
  });

  it("asks before it deletes, and says that this is not only here", async () => {
    const page = setup("?tags_any=3&view=7");
    await openTab(page);
    await menuItem(page, "Home", "Delete");
    const dialog = within(await screen.findByRole("alertdialog", { name: "Delete the view “Home”?" }));
    expect(dialog.getByText(/^It is deleted in Paperless-ngx too/)).toBeInTheDocument();
    expect(del).not.toHaveBeenCalled();
    await page.user.click(dialog.getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("“Home” deleted")).toBeInTheDocument();
    expect(del).toHaveBeenCalledWith("/saved-views/7");
    await waitFor(() => expect(page.search()).toBe("?tags_any=3"));
    await dialogGone();
    expect(screen.queryByRole("button", { name: "Actions for Home" })).not.toBeInTheDocument();
  });
});

describe("a view that is only partly shown", () => {
  beforeEach(() => {
    stored = [{ ...HOME, unsupported: 2 }];
  });

  it("says why, leads to Paperless-ngx, and can be updated", async () => {
    const page = setup("?tags_any=3&correspondents=4&view=7");
    await openTab(page);
    expect(await screen.findByText(/^2 rules of this view .* Updating the view keeps what is not shown\./)).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "Open in Paperless-ngx" });
    expect(link.getAttribute("href")).toMatch(/^https?:\/\/[^/]+\/view\/7$/);
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByRole("button", { name: "Update" })).toBeInTheDocument();
  });

  it("promises nothing about updates to somebody who cannot make any", async () => {
    stored = [{ ...stored[0], owner: 8, user_can_change: false }];
    const page = setup("?tags_any=3&view=7");
    await openTab(page);
    expect(await screen.findByText(/^2 rules of this view/)).not.toHaveTextContent("Updating the view");
  });
});

describe("permissions", () => {
  const CHANGED = "?tags_any=2&view=7";

  it("has no tab and no request without the permission to see views", async () => {
    const page = setup("?tags_any=3&view=7", ["view_savedview"]);
    expect(await screen.findByRole("tab", { name: "Columns" })).toBeInTheDocument();
    await screen.findByRole("button", { name: "Sort by Title" });
    expect(screen.queryByRole("tab", { name: "Views" })).not.toBeInTheDocument();
    expect(get).not.toHaveBeenCalledWith("/saved-views", expect.anything());
    expect(page.search()).toContain("tags_any=3");
  });

  it("lets somebody else's view be opened and reset, not changed", async () => {
    stored = [{ ...HOME, owner: 8, user_can_change: false }];
    const page = setup(CHANGED);
    await openTab(page);
    expect(await screen.findByRole("button", { name: "Reset" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Update" })).not.toBeInTheDocument();
    await page.user.click(screen.getByRole("button", { name: "Actions for Home" }));
    expect((await screen.findAllByRole("menuitem")).map((node) => node.textContent)).toEqual(["Open at start"]);
  });

  it("offers only what the user may do", async () => {
    const page = setup(CHANGED, ["add_savedview", "change_savedview"]);
    await openTab(page);
    await screen.findByRole("button", { name: "Reset" });
    expect(screen.queryByRole("button", { name: "Save current view" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Update" })).not.toBeInTheDocument();
    await page.user.click(screen.getByRole("button", { name: "Actions for Home" }));
    expect((await screen.findAllByRole("menuitem")).map((node) => node.textContent)).toEqual(["Open at start", "Delete"]);
  });

  it("does not offer to delete without that permission", async () => {
    const page = setup("", ["delete_savedview"]);
    await openTab(page);
    await page.user.click(await screen.findByRole("button", { name: "Actions for Home" }));
    expect((await screen.findAllByRole("menuitem")).map((node) => node.textContent)).toEqual(["Open at start", "Rename"]);
  });
});

describe("the default view", () => {
  const row = (name: string) =>
    screen.getAllByRole("listitem").find((node) => node.textContent?.startsWith(name))?.textContent;
  const defaults = () => put.mock.calls.filter(([path]) => path === "/saved-views/default").map(([, body]) => body);

  it("is set, replaced and cleared from the menu, and the mark is where the list has it", async () => {
    const page = setup();
    await openTab(page);
    await menuItem(page, "Home", "Open at start");
    expect(await screen.findByText("“Home” now opens when you start the app")).toBeInTheDocument();
    await waitFor(() => expect(row("Home")).toBe("HomeOpens at start"));
    // It is for the next start: the list on screen stays.
    expect(page.search()).toBe("");

    await menuItem(page, "Taxes", "Open at start");
    await waitFor(() => expect([row("Home"), row("Taxes")]).toEqual(["Home", "TaxesOpens at start"]));

    await menuItem(page, "Taxes", "Do not open at start");
    expect(await screen.findByText("The app now starts with all documents")).toBeInTheDocument();
    await waitFor(() => expect(row("Taxes")).toBe("Taxes"));
    expect(defaults()).toEqual([{ view: 7 }, { view: 3 }, { view: null }]);
    expect(patch).not.toHaveBeenCalled();
  });

  it("can be somebody else's view, which is not changed by it", async () => {
    stored = [{ ...HOME, owner: 8, user_can_change: false }];
    const page = setup("", ["change_savedview", "delete_savedview"]);
    await openTab(page);
    await menuItem(page, "Home", "Open at start");
    await waitFor(() => expect(row("Home")).toBe("HomeOpens at start · Shared"));
    expect(patch).not.toHaveBeenCalled();
  });

  it("stays as it is when it is refused, and that is said", async () => {
    stored = [HOME, { ...TAXES, is_default: true }];
    put.mockRejectedValue(new ApiError(403, "permission_denied", "x"));
    const page = setup();
    await openTab(page);
    await menuItem(page, "Home", "Open at start");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This could not be stored. Your account needs the permission “UISettings: Add” in Paperless-ngx.",
    );
    expect(screen.queryByText(/now opens when you start/)).not.toBeInTheDocument();
    expect([row("Home"), row("Taxes")]).toEqual(["Home", "TaxesOpens at start"]);
  });

  it("is given up when the view turns out to be gone, and the list learns it", async () => {
    const page = setup();
    await openTab(page);
    await viewButton("Home");
    stored = [TAXES];
    put.mockRejectedValue(new ApiError(404, "not_found", "x"));
    await menuItem(page, "Home", "Open at start");
    expect(await screen.findByRole("alert")).not.toHaveTextContent("UISettings");
    await waitFor(() => expect(screen.queryByRole("button", { name: "Actions for Home" })).not.toBeInTheDocument());
  });

  it("waits for a look that is being stored: both are in the same settings", async () => {
    const page = setup("?tags_any=3&view=7");
    await screen.findByRole("button", { name: "Leave view Home" });
    await openTab(page);
    const answer = put.getMockImplementation()!;
    let release = () => {};
    const released = new Promise<void>((resolve) => (release = resolve));
    put.mockImplementationOnce(async (...request) => {
      await released;
      return answer(...request);
    });
    await menuItem(page, "Home", "Update to current list");
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    await menuItem(page, "Home", "Open at start");
    await act(async () => {});
    expect(put.mock.calls.map(([path]) => path)).toEqual(["/saved-views/7/display"]);
    await act(async () => release());
    await waitFor(() => expect(defaults()).toEqual([{ view: 7 }]));
  });
});

const groupBy = async ({ user }: Setup, axis: string) => {
  await user.click(screen.getByRole("button", { name: /^Group by/ }));
  await user.click(await screen.findByRole("menuitemradio", { name: axis }));
  await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
};

describe("grouping and columns", () => {
  it("come back with the view they were saved with, and stay for the others", async () => {
    const page = setup("?tags_any=3&view=7");
    await screen.findByRole("button", { name: "Leave view Home" });
    await groupBy(page, "Tags");
    await page.user.click(screen.getByRole("tab", { name: "Columns" }));
    await page.user.click(await screen.findByRole("checkbox", { name: "Type" }));
    await page.user.click(screen.getByRole("tab", { name: "Views" }));
    // The filters are the ones of the view, so the menu has it.
    await menuItem(page, "Home", "Update to current list");
    await screen.findByText("View updated");
    expect(await grid()).toHaveAttribute("data-groups", "2");

    await groupBy(page, "None");
    await page.user.click(screen.getByRole("tab", { name: /^Columns/ }));
    await page.user.click(await screen.findByRole("button", { name: "Reset columns" }));
    expect(await screen.findByRole("button", { name: "Sort by Type" })).toBeInTheDocument();
    await page.user.click(screen.getByRole("tab", { name: "Views" }));
    await page.user.click(await viewButton("Taxes"));
    await waitFor(() => expect(page.search()).toContain("view=3"));
    expect(await grid()).toHaveAttribute("data-groups", "0");
    expect(screen.getByRole("button", { name: "Sort by Type" })).toBeInTheDocument();

    await page.user.click(await viewButton("Home"));
    await waitFor(async () => expect(await grid()).toHaveAttribute("data-groups", "2"));
    expect(screen.queryByRole("button", { name: "Sort by Type" })).not.toBeInTheDocument();
  });

  it("are forgotten with the view", async () => {
    const KEY = "simplepaperless.documentViews.3";
    localStorage.setItem(KEY, JSON.stringify({ byView: { 7: { groupBy: "tags" }, 99: { groupBy: "year" } } }));
    const page = setup();
    await openTab(page);
    await viewButton("Home");
    await waitFor(() => expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({ byView: { 7: { groupBy: "tags" } } }));
  });

  it("are kept for each user of the browser, whatever the others may see", async () => {
    const mine = setup("?tags_any=3&view=7");
    await screen.findByRole("button", { name: "Leave view Home" });
    await groupBy(mine, "Tags");
    await openTab(mine);
    await menuItem(mine, "Home", "Update to current list");
    await screen.findByText("View updated");
    await groupBy(mine, "None");
    mine.unmount();

    const all = stored;
    stored = [TAXES];
    const theirs = setup("", [], 4);
    await openTab(theirs);
    await viewButton("Taxes");
    expect(screen.queryByRole("button", { name: "Home" })).not.toBeInTheDocument();
    theirs.unmount();

    stored = all;
    const again = setup();
    await openTab(again);
    expect(await grid()).toHaveAttribute("data-groups", "0");
    await again.user.click(await viewButton("Home"));
    await waitFor(async () => expect(await grid()).toHaveAttribute("data-groups", "2"));
  });

  it("stay with a new view when an older list arrives after it", async () => {
    const page = setup("?tags_any=3");
    await openTab(page);
    await viewButton("Home");
    await groupBy(page, "Tags");

    // The list is asked for, and then a view is saved.
    const before = { count: 2, results: [...stored] };
    const answer = get.getMockImplementation()!;
    let answerOlder = () => {};
    get.mockImplementation((path, options) => {
      if (path !== "/saved-views") return answer(path, options);
      get.mockImplementation(answer);
      return new Promise((resolve) => (answerOlder = () => resolve(before)));
    });
    await page.user.click(screen.getByRole("button", { name: "Refresh" }));
    await page.user.click(screen.getByRole("button", { name: "Save current view" }));
    await page.user.type(await screen.findByRole("textbox", { name: "Name" }), "New");
    let save = () => {};
    const create = post.getMockImplementation()!;
    post.mockImplementation(async (...request) => {
      await new Promise<void>((resolve) => (save = resolve));
      return create(...request);
    });
    await page.user.click(screen.getByRole("button", { name: "Save" }));
    // The older answer comes at the worst moment: before anything was asked again.
    const off = appEvents.on("savedViewsChanged", () => answerOlder());
    await act(async () => save());
    off();

    await waitFor(() => expect(page.search()).toBe("?tags_any=3&view=9"));
    await dialogGone();
    expect(await viewButton("New")).toHaveAttribute("aria-current", "true");
    await groupBy(page, "None");
    await page.user.click(await viewButton("Home"));
    await page.user.click(await viewButton("New"));
    await waitFor(async () => expect(await grid()).toHaveAttribute("data-groups", "2"));
  });
});

describe("the look in Paperless-ngx", () => {
  const KEY = "simplepaperless.documentViews.3";
  const NOT_STORED = /^The view was saved, but its grouping and columns could not be stored/;
  const here = () => JSON.parse(localStorage.getItem(KEY) ?? '{"byView":{}}').byView;
  const LOOK: ViewDisplay = {
    group_by: "tags",
    storage_path_folders: true,
    nested_tags: true,
    column_order: [...DEFAULT_PREFS.columnOrder],
    hidden_columns: [...DEFAULT_PREFS.hiddenColumns],
  };
  const openHome = async (page: Setup) => {
    await screen.findByRole("button", { name: "Leave view Home" });
    await openTab(page);
  };
  const update = (page: Setup) => menuItem(page, "Home", "Update to current list");
  const saveAs = async (page: Setup, name: string) => {
    await page.user.click(await screen.findByRole("button", { name: "Save current view" }));
    await page.user.type(await screen.findByRole("textbox", { name: "Name" }), `${name}{Enter}`);
  };
  /** Let the next call of a mock wait. Gives what lets it go on. */
  const hold = (mock: typeof put | typeof patch) => {
    const answer = mock.getMockImplementation()!;
    let release = () => {};
    const released = new Promise<void>((resolve) => (release = resolve));
    mock.mockImplementationOnce(async (...request) => {
      await released;
      return answer(...request);
    });
    return () => act(async () => release());
  };
  const refresh = async ({ user }: Setup) => {
    get.mockClear();
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(get).toHaveBeenCalledWith("/saved-views", expect.anything()));
    await act(async () => {});
  };
  /** Without the signal that goes with them. */
  const sentLooks = () => put.mock.calls.map(([path, look]) => [path, look]);
  const order = (mock: typeof put | typeof patch | typeof post, call = 0) => mock.mock.invocationCallOrder[call];

  it("is sent with Update, once the view has answered, and then comes from the server", async () => {
    const page = setup("?tags_any=3&view=7");
    await openHome(page);
    await groupBy(page, "Tags");
    const answerView = hold(patch);
    const answerLook = hold(put);
    await update(page);
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    expect(put).not.toHaveBeenCalled();
    await answerView();
    // The view is saved, whatever is still on its way.
    expect(await screen.findByText("View updated")).toBeInTheDocument();
    expect(sentLooks()).toEqual([["/saved-views/7/display", LOOK]]);
    expect(here()).toHaveProperty("7.groupBy", "tags");
    await answerLook();
    // A tab of Paperless-ngx can still erase it there, so this browser keeps its own.
    expect(here()).toHaveProperty("7.groupBy", "tags");
    // The one of the server comes first all the same.
    stored = stored.map((view) => (view.id === 7 ? { ...view, display: { ...LOOK, hidden_columns: ["tags"] } } : view));
    await refresh(page);
    await groupBy(page, "None");
    await page.user.click(await viewButton("Home"));
    await waitFor(async () => expect(await grid()).toHaveAttribute("data-groups", "2"));
    expect(screen.queryByRole("button", { name: "Sort by Tags" })).not.toBeInTheDocument();
    expect(screen.queryByText(NOT_STORED)).not.toBeInTheDocument();
  });

  it("is still in this browser when it was erased on the server", async () => {
    const page = setup("?tags_any=3&view=7");
    await openHome(page);
    await groupBy(page, "Tags");
    await update(page);
    await waitFor(() => expect(stored.find(({ id }) => id === 7)?.display).toEqual(LOOK));
    stored = [HOME, TAXES];
    await refresh(page);
    await groupBy(page, "None");
    await page.user.click(await viewButton("Home"));
    await waitFor(async () => expect(await grid()).toHaveAttribute("data-groups", "2"));
  });

  it("is sent with a new view, which is open before that is done", async () => {
    const page = setup("?tags_any=3");
    await openTab(page);
    await groupBy(page, "Tags");
    const answerLook = hold(put);
    await saveAs(page, "New");
    await dialogGone();
    expect(page.search()).toBe("?tags_any=3&view=9");
    expect(sentLooks()).toEqual([["/saved-views/9/display", LOOK]]);
    // It can be used meanwhile, with its look.
    await groupBy(page, "None");
    await page.user.click(await viewButton("New"));
    await waitFor(async () => expect(await grid()).toHaveAttribute("data-groups", "2"));
    await answerLook();
    expect(await viewButton("New")).toHaveAttribute("aria-current", "true");
  });

  it("comes before what this browser remembers, and is checked like that", async () => {
    localStorage.setItem(KEY, JSON.stringify({ byView: { 7: { groupBy: "year" }, 3: { groupBy: "tags" } } }));
    stored = [
      { ...HOME, display: { group_by: "tags", column_order: ["title", "from_the_future"], hidden_columns: ["tags"] } },
      // Nothing in it that this version knows.
      { ...TAXES, display: { group_by: "from_the_future" } },
    ];
    const page = setup();
    await openTab(page);
    await page.user.click(await viewButton("Home"));
    await waitFor(async () => expect(await grid()).toHaveAttribute("data-groups", "2"));
    expect(screen.queryByRole("button", { name: "Sort by Tags" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sort by Created" })).toBeInTheDocument();
    await groupBy(page, "None");
    await page.user.click(await viewButton("Taxes"));
    await waitFor(async () => expect(await grid()).toHaveAttribute("data-groups", "2"));
    // Nothing is uploaded by itself.
    expect(put).not.toHaveBeenCalled();
    expect(here()).toEqual({ 7: { groupBy: "year" }, 3: { groupBy: "tags" } });
  });

  it("is the new one while that is on its way and the list still has the one before", async () => {
    stored = [{ ...HOME, display: { ...LOOK, group_by: null } }];
    const page = setup("?tags_any=3&view=7");
    await openHome(page);
    await groupBy(page, "Tags");
    const answerLook = hold(put);
    await update(page);
    await screen.findByText("View updated");
    await waitFor(() => expect(get.mock.calls.filter(([path]) => path === "/saved-views")).toHaveLength(2));
    await groupBy(page, "None");
    await page.user.click(await viewButton("Home"));
    await waitFor(async () => expect(await grid()).toHaveAttribute("data-groups", "2"));
    await answerLook();
    expect(here()).toHaveProperty("7.groupBy", "tags");
  });

  it.each([
    ["cannot be stored", new ApiError(502, "paperless_unreachable", "x")],
    ["may not be stored any more", new ApiError(403, "permission_denied", "x")],
  ])("gives way to the older one of the server when it %s, and that is said", async (_, error) => {
    stored = [{ ...HOME, display: { ...LOOK, group_by: null } }];
    put.mockRejectedValue(error);
    const page = setup("?tags_any=3&view=7");
    await openHome(page);
    await groupBy(page, "Tags");
    await update(page);
    expect(await screen.findByText(NOT_STORED)).toBeInTheDocument();
    expect(patch).toHaveBeenCalledTimes(1);
    await page.user.click(await viewButton("Home"));
    await waitFor(async () => expect(await grid()).toHaveAttribute("data-groups", "0"));
  });

  it("stays in this browser when it cannot be stored, and that is said", async () => {
    put.mockRejectedValueOnce(new ApiError(502, "paperless_unreachable", "x"));
    const page = setup("?tags_any=3&view=7");
    await openHome(page);
    await groupBy(page, "Tags");
    await update(page);
    expect(await screen.findByText(NOT_STORED)).toBeInTheDocument();
    expect(here()).toHaveProperty("7.groupBy", "tags");
    await groupBy(page, "None");
    await page.user.click(await viewButton("Home"));
    await waitFor(async () => expect(await grid()).toHaveAttribute("data-groups", "2"));
    // The next Update tries again.
    await update(page);
    await waitFor(() => expect(stored.find(({ id }) => id === 7)?.display).toEqual({ ...LOOK }));
    expect(put).toHaveBeenCalledTimes(2);
  });

  it("stays in this browser without a word for an account that may not store settings", async () => {
    put.mockRejectedValue(new ApiError(403, "permission_denied", "x"));
    const page = setup("?tags_any=3&view=7");
    await openHome(page);
    await groupBy(page, "Tags");
    await update(page);
    await screen.findByText("View updated");
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    // Nor is it asked again.
    await saveAs(page, "New");
    await dialogGone();
    await waitFor(() => expect(page.search()).toContain("view=9"));
    await act(async () => {});
    expect(put).toHaveBeenCalledTimes(1);
    expect(Object.keys(here())).toEqual(["7", "9"]);
    await groupBy(page, "None");
    await page.user.click(await viewButton("Home"));
    await waitFor(async () => expect(await grid()).toHaveAttribute("data-groups", "2"));
    expect(screen.queryByText(NOT_STORED)).not.toBeInTheDocument();
  });

  it("is sent also when the page is left before the view has answered", async () => {
    const page = setup("?tags_any=3&view=7");
    await openHome(page);
    await groupBy(page, "Tags");
    const answerView = hold(patch);
    await update(page);
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    await page.user.click(screen.getByRole("button", { name: "Another page" }));
    expect(screen.queryByTestId("grid")).not.toBeInTheDocument();
    await answerView();
    await waitFor(() => expect(sentLooks()).toEqual([["/saved-views/7/display", LOOK]]));
    expect(here()).toHaveProperty("7.groupBy", "tags");
  });

  it("is sent for the next user, also when the one before might not store any", async () => {
    const signedInAs = (id: number) =>
      makeAuth({
        bootstrap: makeBootstrap({ user: { ...makeBootstrap().user, id }, permissions: ALL_PERMISSIONS }),
      });
    const router = createMemoryRouter(
      [
        { path: "/login", element: <p>login</p> },
        { path: "*", element: <RequireAuth><UploadProvider><Pages /><Address /></UploadProvider></RequireAuth> },
      ],
      { initialEntries: ["/documents?tags_any=3&view=7"] },
    );
    const app = (auth: AuthValue) => (
      <Providers auth={auth} referenceData={makeReferenceData(REFERENCE)}>
        <RouterProvider router={router} />
      </Providers>
    );
    const view = render(app(signedInAs(3)));
    const page = { ...view, user: userEvent.setup(), search: () => "" } as unknown as Setup;
    put.mockRejectedValue(new ApiError(403, "permission_denied", "x"));
    await openHome(page);
    for (let i = 0; i < 2; i++) {
      await update(page);
      await waitFor(() => expect(patch).toHaveBeenCalledTimes(i + 1));
      await act(async () => {});
    }
    expect(put).toHaveBeenCalledTimes(1);

    view.rerender(app(makeAuth({ status: "signedOut", bootstrap: null, signedOutReason: "signedOut" })));
    expect(await screen.findByText("login")).toBeInTheDocument();
    view.rerender(app(signedInAs(8)));
    await act(() => router.navigate("/documents?tags_any=3&view=7"));
    await openHome(page);
    await update(page);
    await waitFor(() => expect(put).toHaveBeenCalledTimes(2));
  });

  it("is not sent beside another change: each waits for the one before, with its look", async () => {
    const page = setup("?tags_any=3");
    await openTab(page);
    const answerLook = hold(put);
    await saveAs(page, "New");
    await dialogGone();
    await groupBy(page, "Tags");
    await menuItem(page, "New", "Update to current list");
    await act(async () => {});
    expect(put).toHaveBeenCalledTimes(1);
    expect(patch).not.toHaveBeenCalled();
    await answerLook();
    await waitFor(() => expect(put).toHaveBeenCalledTimes(2));
    expect(put.mock.calls.map(([, look]) => (look as ViewDisplay).group_by)).toEqual([null, "tags"]);
    expect([order(post), order(put), order(patch), order(put, 1)]).toEqual(
      [order(post), order(put), order(patch), order(put, 1)].sort((a, b) => a - b),
    );
  });

  it("is not sent when a view is renamed, and is still known then", async () => {
    stored = [{ ...HOME, display: LOOK }];
    const page = setup();
    await openTab(page);
    await viewButton("Home");
    // The list cannot be loaded again: what is known has to do.
    const answer = get.getMockImplementation()!;
    get.mockImplementation(async (path, options) => {
      if (path === "/saved-views") throw new ApiError(502, "paperless_unreachable", "x");
      return answer(path, options);
    });
    await menuItem(page, "Home", "Rename");
    const name = await screen.findByRole("textbox", { name: "Name" });
    await page.user.clear(name);
    await page.user.type(name, "House{Enter}");
    await dialogGone();
    await page.user.click(await viewButton("House"));
    await waitFor(async () => expect(await grid()).toHaveAttribute("data-groups", "2"));
    expect(put).not.toHaveBeenCalled();
  });

  it("is not sent, nor anything that waits, once the session has ended", async () => {
    const session = new AbortController();
    const page = setup("?tags_any=3&view=7", [], 3, { sessionSignal: session.signal });
    await openHome(page);
    await groupBy(page, "Tags");
    const answerView = hold(patch);
    await update(page);
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    await menuItem(page, "Home", "Delete");
    await page.user.click(await screen.findByRole("button", { name: "Delete" }));
    const emitted = vi.fn();
    const off = appEvents.on("savedViewsChanged", emitted);
    session.abort();
    await answerView();
    await act(async () => {});
    off();
    expect(put).not.toHaveBeenCalled();
    expect(del).not.toHaveBeenCalled();
    expect(emitted).not.toHaveBeenCalled();
    expect(screen.queryByText("View updated")).not.toBeInTheDocument();
    // The view was saved, and this is still that user's.
    expect(here()).toHaveProperty("7.groupBy", "tags");
  });
});

describe("on a phone", () => {
  beforeEach(() => setViewportWidth(390));
  const openSheet = async ({ user }: Setup) => {
    await user.click(await screen.findByRole("button", { name: /^Show filters/ }));
    return within(await screen.findByRole("dialog", { name: "Filters and views" }));
  };

  it("shares the sheet with the filters, which keep their button", async () => {
    const page = setup();
    const sheet = await openSheet(page);
    expect(sheet.getAllByRole("tab").map((node) => node.textContent)).toEqual(["Filters", "Views"]);
    expect(await sheet.findByRole("button", { name: "Show 1 document" })).toBeInTheDocument();
    await page.user.click(sheet.getByRole("tab", { name: "Views" }));
    expect(await sheet.findByRole("button", { name: "Taxes" })).toBeInTheDocument();
    expect(sheet.queryByRole("button", { name: /^Show 1/ })).not.toBeInTheDocument();
  });

  it("closes when a view is opened", async () => {
    const page = setup();
    const sheet = await openSheet(page);
    await page.user.click(sheet.getByRole("tab", { name: "Views" }));
    await page.user.click(await sheet.findByRole("button", { name: "Home" }));
    await waitFor(() => expect(page.search()).toBe("?tags_any=3&view=7"));
    await dialogGone();
    expect(screen.getByRole("button", { name: "Leave view Home" })).toBeInTheDocument();
  });
});
