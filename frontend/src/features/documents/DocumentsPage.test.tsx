import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { ApiError } from "@/api/client";
import { appEvents } from "@/lib/appEvents";
import { get, lastListCall, resetGateway, ROWS, rowTexts, setup, store, UP_TO_3 } from "@/test/documentsPage";
import { grid } from "@/test/documentsPageStubs";
import { ALL_PERMISSIONS, READ_ONLY } from "@/test/fixtures";
import { setViewportWidth } from "@/test/matchMedia";
import { returnAfter } from "@/test/returnToApp";
import { pullDown } from "@/test/touch";
import { makePage, makeRow } from "./testRows";

// The list itself. The rest of the page is in the files beside this one: bulk, folders, preview, previewEdits.

vi.mock("@/api/client", async (original) => (await import("@/test/apiMock")).mockClient(original));
vi.mock("@/components/filePreview/FilePreview", async () => ({
  default: (await import("@/test/documentsPageStubs")).FilePreviewStub,
}));
vi.mock("ag-grid-react", async () => ({ AgGridReact: (await import("@/test/documentsPageStubs")).GridStub }));

beforeEach(resetGateway);

describe("the list", () => {
  it("shows the documents, newest first, and how many there are", async () => {
    setup();
    expect(await screen.findByText("Water bill")).toBeInTheDocument();
    expect(screen.getByTestId("grid")).toHaveAttribute("data-sort", "created desc");
    expect(screen.getByText("3 documents")).toBeInTheDocument();
    expect(screen.getByTestId("headings")).toHaveTextContent(
      "File type|Title|Correspondent|Type|Tags|Created|Added|ASN|Pages",
    );
    expect(rowTexts()[0]).toContain("Aqua Water");
  });

  it("opens the document that is clicked and keeps the filters", async () => {
    const { user, router } = setup({ route: "/documents?tags_any=2" });
    await user.click(await screen.findByText("Tax letter"));
    expect(router.state.location).toMatchObject({ pathname: "/documents/2", search: "?tags_any=2" });
  });

  it("asks for what the address says, in the gateway's words", async () => {
    setup({ route: "/documents?tags_any=2,x&created_from=2025-01-01&bogus=1" });
    await screen.findByText("Water bill");
    expect(lastListCall()).toBe(
      "/documents?tags_any=2&created_from=2025-01-01&ordering=-created&page=1&page_size=500",
    );
  });

  it("hides and brings back a column", async () => {
    const { user } = setup();
    await screen.findByText("Water bill");
    await user.click(screen.getByRole("tab", { name: "Columns" }));
    await user.click(await screen.findByRole("checkbox", { name: "ASN" }));
    await waitFor(() => expect(screen.getByTestId("headings")).not.toHaveTextContent("ASN"));
    expect(screen.getByRole("tab", { name: "Columns, changed" })).toBeInTheDocument();
    // It is what a row is known by.
    expect(screen.getByRole("checkbox", { name: "Title" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Reset columns" }));
    await waitFor(() => expect(screen.getByTestId("headings")).toHaveTextContent("ASN"));
    expect(screen.getByRole("button", { name: "Reset columns" })).toBeDisabled();
  });

  it("remembers the tab of the sidebar", async () => {
    const { user, unmount } = setup();
    await user.click(await screen.findByRole("tab", { name: "Columns" }));
    unmount();
    setup();
    expect(await screen.findByRole("tab", { name: "Columns" })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByRole("tab", { name: "Views" })).not.toBeInTheDocument();
    await screen.findByText("Water bill");
  });
});

describe("grouping", () => {
  it("shows a document under each of its tags, and remembers the choice", async () => {
    const { user, unmount } = setup();
    await screen.findByText("Water bill");
    await user.click(screen.getByRole("button", { name: "Group by" }));
    await user.click(await screen.findByRole("menuitemradio", { name: "Tags" }));
    await waitFor(() => expect(screen.getAllByTestId("group")).toHaveLength(4));
    expect(screen.getAllByTestId("group").map((g) => g.textContent)).toEqual([
      "No tags1",
      "Inbox1",
      "Bank1",
      "Home1",
    ]);
    expect(rowTexts().filter((text) => text?.includes("Water bill"))).toHaveLength(2);
    unmount();
    setup();
    expect(await screen.findByRole("button", { name: "Group by: Tags" })).toBeInTheDocument();
  });

  it("collapses groups and opens them all again", async () => {
    localStorage.setItem("simplepaperless.documents", JSON.stringify({ groupBy: "year" }));
    const { user } = setup();
    await user.click(await screen.findByRole("button", { name: "Collapse 2025" }));
    await waitFor(() => expect(screen.queryByText("Tax letter")).not.toBeInTheDocument());
    expect(screen.getAllByTestId("group").map((g) => g.textContent)).toEqual(["20261", "20251", "20241"]);
    await user.click(screen.getByRole("button", { name: "Expand all" }));
    expect(await screen.findByText("Tax letter")).toBeInTheDocument();
  });
});

describe("search", () => {
  it("asks the server once the typing pauses, and sorts by relevance", async () => {
    const { user, router } = setup();
    await screen.findByText("Water bill");
    get.mockResolvedValue(makePage([ROWS[1], ROWS[0]]));
    await user.type(screen.getByRole("textbox", { name: "Search documents" }), "tax");
    expect(await screen.findByText("2 documents")).toBeInTheDocument();
    expect(router.state.location.search).toBe("?query=tax");
    expect(lastListCall()).toBe("/documents?query=tax&page=1&page_size=500");
    expect(screen.getByTestId("grid")).toHaveAttribute("data-sort", "");
    expect(screen.getByText(/Sorted by relevance/)).toBeInTheDocument();
  });

  it("keeps a filter set while the typing pauses", async () => {
    const { user, router } = setup();
    await screen.findByText("Water bill");
    await user.type(screen.getByRole("textbox", { name: "Search documents" }), "tax");
    await user.click(screen.getByRole("checkbox", { name: /^Bank/ }));
    await waitFor(() => expect(router.state.location.search).toBe("?query=tax&tags_any=2"));
  });

  it("is focused by the slash key", async () => {
    const { user } = setup();
    await screen.findByText("Water bill");
    await user.keyboard("/");
    expect(screen.getByRole("textbox", { name: "Search documents" })).toHaveFocus();
  });
});

describe("empty and broken", () => {
  it("offers to clear filters that match nothing", async () => {
    get.mockResolvedValue(makePage([]));
    const { user, router } = setup({ route: "/documents?query=nope&tags_any=2" });
    await screen.findByText("No documents match");
    await user.click(screen.getByRole("button", { name: "Clear search and filters" }));
    await waitFor(() => expect(router.state.location.search).toBe(""));
  });

  it("invites to upload into an empty archive, if one may", async () => {
    get.mockResolvedValue(makePage([]));
    const { unmount } = setup();
    expect(await screen.findByText("Your archive is empty")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Upload documents" })).toBeInTheDocument();
    unmount();
    setup({ bootstrap: { permissions: READ_ONLY } });
    expect(await screen.findByText("Your archive is empty")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Upload documents" })).not.toBeInTheDocument();
  });

  it("shows what went wrong and tries again", async () => {
    get.mockRejectedValueOnce(new ApiError(502, "paperless_unreachable", "x"));
    const { user } = setup();
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Water bill")).toBeInTheDocument();
  });

  it("keeps the rows of a list that broke off, and says it is not complete", async () => {
    get
      .mockResolvedValueOnce(makePage(ROWS, { count: 900, has_next: true }))
      .mockRejectedValueOnce(new ApiError(502, "paperless_unreachable", "x"));
    setup();
    expect(await screen.findByText(/The list is not complete/)).toBeInTheDocument();
    expect(screen.getByText("Loaded 3 of 900")).toBeInTheDocument();
    expect(screen.getByText("Water bill")).toBeInTheDocument();
  });

  it("says when there are more documents than it groups", async () => {
    store({ groupBy: "year" });
    get.mockResolvedValue(makePage(ROWS, { count: 9000, has_next: true }));
    const { user } = setup(UP_TO_3);
    expect(await screen.findByText(/Only the first 3 documents are grouped/)).toBeInTheDocument();
    expect(screen.getByText("Loaded 3 of 9,000")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByText(/Only the first/)).not.toBeInTheDocument());
  });
});

it("updates a document that was edited elsewhere, without reloading the list", async () => {
  const { referenceData } = setup();
  await screen.findByText("Water bill");
  const before = get.mock.calls.length;
  get.mockResolvedValue({ ...ROWS[0], title: "Gas bill", content: "", notes: [] });
  act(() => appEvents.emit("documentsChanged", { ids: [1] }));
  expect(await screen.findByText("Gas bill")).toBeInTheDocument();
  expect(get.mock.calls.slice(before).map(([path]) => path)).toEqual(["/documents/1"]);
  // The provider of the counts hears of it by itself, on every page.
  expect(referenceData.refresh).not.toHaveBeenCalled();
});

describe("what is older than the server", () => {
  afterEach(() => vi.restoreAllMocks());

  it.each(["/documents", "/documents/1"])("is reloaded when the user comes back to %s", async (route) => {
    const { referenceData } = setup({ route });
    await screen.findByText("Water bill");
    get.mockClear();
    get.mockResolvedValue(makePage([ROWS[1]]));
    returnAfter(29_000);
    expect(get).not.toHaveBeenCalled();
    returnAfter(31_000);
    await waitFor(() => expect(screen.queryByText("Water bill")).not.toBeInTheDocument());
    expect(screen.getByText("Tax letter")).toBeInTheDocument();
    expect(get).toHaveBeenCalledTimes(1);
    expect(referenceData.refresh).toHaveBeenCalledExactlyOnceWith();
  });

  describe("and cannot be reloaded on a return", () => {
    const offline = new ApiError(0, "network_error", "x");
    /** Back in the app, and the request that this starts has failed. */
    const returnInVain = async () => {
      get.mockClear().mockRejectedValue(offline);
      returnAfter(31_000);
      expect(get).toHaveBeenCalledTimes(1);
      await act(async () => {});
    };

    it("stays as it is without a word, and the next return reloads it", async () => {
      setup();
      await screen.findByText("Water bill");
      await returnInVain();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
      expect(rowTexts()).toHaveLength(3);
      expect(screen.getByText("3 documents")).toBeInTheDocument();
      get.mockResolvedValue(makePage([ROWS[1]]));
      returnAfter(62_000);
      await waitFor(() => expect(rowTexts()).toHaveLength(1));
    });

    it("leaves an empty list its text, also while the request is on its way", async () => {
      get.mockResolvedValue(makePage([]));
      setup({ route: "/documents?inbox=true" });
      await screen.findByText("No documents match");
      let refuse = (_: Error) => {};
      get.mockReturnValue(new Promise((_, reject) => (refuse = reject)));
      returnAfter(31_000);
      expect(screen.getByText("No documents match")).toBeInTheDocument();
      await act(async () => refuse(offline));
      expect(screen.getByText("No documents match")).toBeInTheDocument();
      get.mockReset().mockResolvedValue(makePage(ROWS));
      returnAfter(62_000);
      await waitFor(() => expect(screen.queryByText("No documents match")).not.toBeInTheDocument());
    });

    it("leaves an error that was there", async () => {
      get
        .mockResolvedValueOnce(makePage(ROWS, { count: 900, has_next: true }))
        .mockRejectedValueOnce(new ApiError(502, "paperless_unreachable", "x"));
      setup();
      const { textContent } = await screen.findByRole("alert");
      await returnInVain();
      expect(screen.getByRole("alert").textContent).toBe(textContent);
      expect(rowTexts()).toHaveLength(3);
    });

    it("is not even asked for without a connection", async () => {
      const { referenceData } = setup();
      await screen.findByText("Water bill");
      get.mockClear();
      vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
      returnAfter(31_000);
      expect(get).not.toHaveBeenCalled();
      expect(referenceData.refresh).not.toHaveBeenCalled();
    });

    it("says so after the Refresh button", async () => {
      const { user } = setup();
      await screen.findByText("Water bill");
      get.mockRejectedValue(offline);
      await user.click(screen.getByRole("button", { name: "Refresh" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("The list is not complete");
    });
  });

  it("has its counts checked with other filters, not with the first ones", async () => {
    const { user, referenceData } = setup();
    await screen.findByText("Water bill");
    expect(referenceData.refreshIfStale).not.toHaveBeenCalled();
    await user.click(screen.getByRole("switch", { name: /^Only documents in the inbox/ }));
    await waitFor(() => expect(lastListCall()).toContain("inbox=true"));
    expect(referenceData.refreshIfStale).toHaveBeenCalledTimes(1);
    expect(referenceData.refresh).not.toHaveBeenCalled();
  });
});

it("takes a deleted document off the list without asking for it", async () => {
  setup();
  await screen.findByText("Water bill");
  const before = get.mock.calls.length;
  act(() => appEvents.emit("documentsChanged", { ids: [1], deleted: true }));
  await waitFor(() => expect(screen.queryByText("Water bill")).not.toBeInTheDocument());
  expect(screen.getByText("Tax letter")).toBeInTheDocument();
  expect(get.mock.calls).toHaveLength(before);
});

it("fills a capped list up again after a deletion", async () => {
  store({ groupBy: "year" });
  get.mockResolvedValue(makePage(ROWS, { count: 9000, has_next: true }));
  setup(UP_TO_3);
  await screen.findByText(/Only the first 3 documents/);
  const before = get.mock.calls.length;
  act(() => appEvents.emit("documentsChanged", { ids: [1], deleted: true }));
  await waitFor(() => expect(get.mock.calls).toHaveLength(before + 1));
  expect(get.mock.calls.at(-1)?.[0]).toContain("page=1&");
});

describe("a list longer than the limit", () => {
  const listCalls = () => get.mock.calls.map(([path]) => path).filter((path) => path.startsWith("/documents?"));
  const NOTICE = /cannot be sorted by/;
  beforeEach(() => {
    get.mockImplementation(async (path) =>
      path.includes("page=1&")
        ? makePage(ROWS, { count: 5, has_next: true })
        : makePage([makeRow(4), makeRow(5)], { count: 5, page: 2 }),
    );
  });

  it("is sorted by the server, and goes on when the end comes near", async () => {
    const { user } = setup(UP_TO_3);
    expect(await screen.findByText("Loaded 3 of 5")).toBeInTheDocument();
    expect(listCalls()).toEqual(["/documents?ordering=-created&page=1&page_size=3"]);
    expect(screen.getByTestId("grid")).toHaveAttribute("data-sort", "created desc");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    // The grid leaves the rows as they came.
    const column = (id: string) => grid.columns.find(({ colId }) => colId === id);
    expect(column("title")?.comparator?.("A", "B")).toBe(0);
    expect(column("tags")).toMatchObject({ sortable: false });
    await user.click(screen.getByRole("button", { name: "scroll to the end" }));
    expect(await screen.findByText("5 documents")).toBeInTheDocument();
    expect(screen.getByText("Document 5")).toBeInTheDocument();
    expect(listCalls().slice(1)).toEqual(["/documents?ordering=-created&page=2&page_size=3"]);
  });

  it("says so when it cannot have the order that was chosen, which is kept", async () => {
    store({ sort: { column: "tags", direction: "asc" } });
    const { user } = setup(UP_TO_3);
    expect(await screen.findByText(/cannot be sorted by Tags, so it shows the newest/)).toBeInTheDocument();
    expect(listCalls()).toEqual(["/documents?page=1&page_size=3"]);
    expect(screen.getByTestId("grid")).toHaveAttribute("data-sort", "");
    await user.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByText(NOTICE)).not.toBeInTheDocument());
    // A shorter list can have it.
    get.mockImplementation(async () => makePage(ROWS));
    act(() => appEvents.emit("documentsChanged", {}));
    await waitFor(() => expect(screen.getByTestId("grid")).toHaveAttribute("data-sort", "tags asc"));
  });

  it("offers only the orders of the server on a phone, and tells the one it has", async () => {
    setViewportWidth(390);
    store({ sort: { column: "storage_path", direction: "asc" } });
    const { user } = setup({ ...UP_TO_3, route: "/documents?tags_any=2" });
    expect(await screen.findByText(NOTICE)).toBeInTheDocument();
    expect(screen.getByText("Created ↓")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "View options" }));
    const sheet = within(await screen.findByRole("dialog", { name: "View" }));
    // One is left, for grouping.
    expect(sheet.getAllByRole("button", { name: "Storage path" })).toHaveLength(1);
    await user.click(sheet.getByRole("button", { name: "Title" }));
    await waitFor(() => expect(listCalls().at(-1)).toContain("&ordering=title&page=1&"));
    await waitFor(() => expect(screen.queryByText(NOTICE)).not.toBeInTheDocument());
  });

  it.each([
    ["Created", { column: "created", direction: "desc" }],
    ["Descending", { column: "created", direction: "desc" }],
    ["Ascending", { column: "created", direction: "asc" }],
  ])("takes a tap on %s for a choice, although the list has fallen back to that order", async (name, sort) => {
    setViewportWidth(390);
    store({ sort: { column: "tags", direction: "asc" } });
    const { user } = setup(UP_TO_3);
    expect(await screen.findByText(NOTICE)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "View options" }));
    const sheet = within(await screen.findByRole("dialog", { name: "View" }));
    await user.click(sheet.getByRole("button", { name }));
    await waitFor(() => expect(screen.queryByText(NOTICE)).not.toBeInTheDocument());
    expect(JSON.parse(localStorage.getItem("simplepaperless.documents")!)).toMatchObject({ sort });
  });

  it("has a progress line without an end, unlike a list that comes by itself", async () => {
    const pages = [makePage(ROWS, { count: 5, has_next: true }), new Promise<never>(() => {})];
    get.mockImplementation(async (path) => (path.includes("page=1&") ? pages[0] : pages[1]));
    const { user, unmount } = setup(UP_TO_3);
    await user.click(await screen.findByRole("button", { name: "scroll to the end" }));
    const line = await screen.findByRole("progressbar", { name: "Loading…" });
    expect(line).not.toHaveAttribute("aria-valuenow");
    unmount();
    setup();
    await waitFor(() =>
      expect(screen.getByRole("progressbar", { name: "Loading…" })).toHaveAttribute("aria-valuenow", "60"),
    );
  });

  it("is not cut off for a grouping that the user may not see", async () => {
    store({ groupBy: "storage_path" });
    setup({
      bootstrap: {
        ...UP_TO_3.bootstrap,
        permissions: ALL_PERMISSIONS.filter((p) => p !== "view_storagepath"),
      },
    });
    expect(await screen.findByText("Loaded 3 of 5")).toBeInTheDocument();
    expect(screen.queryByText(/documents are grouped/)).not.toBeInTheDocument();
    expect(listCalls()).toEqual(["/documents?ordering=-created&page=1&page_size=3"]);
  });

  it("falls back to relevance in a search", async () => {
    setViewportWidth(390);
    get.mockImplementation(async () => makePage(ROWS));
    const { user } = setup({ ...UP_TO_3, route: "/documents?query=tax" });
    await screen.findByText("Water bill");
    await user.click(screen.getByRole("button", { name: "View options" }));
    const sheet = within(await screen.findByRole("dialog", { name: "View" }));
    await user.click(sheet.getAllByRole("button", { name: "Storage path" })[1]);
    await waitFor(() => expect(screen.getByText("Storage path ↑")).toBeInTheDocument());
    // It grows beyond the limit.
    get.mockImplementation(async () => makePage(ROWS, { count: 5, has_next: true }));
    act(() => appEvents.emit("documentsChanged", {}));
    expect(await screen.findByText(/by Storage path, so it is sorted by relevance/)).toBeInTheDocument();
    expect(screen.getByText("Sorted by relevance")).toBeInTheDocument();
  });

  it("is refreshed after a deletion, which moves the pages", async () => {
    setup(UP_TO_3);
    await screen.findByText("Loaded 3 of 5");
    act(() => appEvents.emit("documentsChanged", { ids: [1], deleted: true }));
    await waitFor(() => expect(listCalls()).toHaveLength(2));
    expect(listCalls().at(-1)).toContain("page=1&");
  });

  it("is loaded up to the limit once it is grouped", async () => {
    const { user } = setup(UP_TO_3);
    await screen.findByText("Loaded 3 of 5");
    await user.click(screen.getByRole("button", { name: "Group by" }));
    await user.click(await screen.findByRole("menuitemradio", { name: "Year" }));
    expect(await screen.findByText(/Only the first 3 documents are grouped/)).toBeInTheDocument();
    expect(listCalls().slice(1)).toEqual(["/documents?page=1&page_size=3"]);
  });
});

it("leaves pulling to the phone: beside the columns there is a button", async () => {
  setup();
  const title = await screen.findByText("Water bill");
  get.mockClear();
  pullDown(title, 140);
  expect(screen.queryByRole("progressbar", { name: "Refreshing…" })).not.toBeInTheDocument();
  expect(lastListCall()).toBeUndefined();
  expect(screen.getByRole("button", { name: "Refresh" })).toBeInTheDocument();
});

describe("on a phone", () => {
  beforeEach(() => setViewportWidth(390));

  it("has no eye: a tap opens the document on its preview", async () => {
    setup();
    await screen.findByText("Water bill");
    expect(screen.queryByRole("button", { name: "Preview" })).not.toBeInTheDocument();
  });

  it("shows one composite row per document", async () => {
    setup();
    const row = (await screen.findByText("Water bill")).closest<HTMLElement>("[data-testid=row]")!;
    expect(within(row).getByText(/^Aqua Water · /)).toBeInTheDocument();
    expect(within(row).getByText("Inbox")).toBeInTheDocument();
    expect(screen.queryByRole("complementary", { name: "Filters" })).not.toBeInTheDocument();
  });

  it("filters in a sheet that tells how many are left", async () => {
    const { user, router } = setup();
    await screen.findByText("Water bill");
    await user.click(screen.getByRole("button", { name: "Show filters" }));
    const sheet = within(await screen.findByRole("dialog", { name: "Filters" }));
    get.mockResolvedValue(makePage([ROWS[1]]));
    await user.click(sheet.getByRole("checkbox", { name: /^Bank/ }));
    await user.click(await sheet.findByRole("button", { name: "Show 1 document" }));
    expect(router.state.location.search).toBe("?tags_any=2");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Show filters, 1 active" })).toBeInTheDocument();
  });

  it("groups and sorts from one sheet", async () => {
    const { user } = setup();
    await screen.findByText("Water bill");
    await user.click(screen.getByRole("button", { name: "View options" }));
    const sheet = within(await screen.findByRole("dialog", { name: "View" }));
    await user.click(sheet.getByRole("button", { name: "Year" }));
    await user.click(sheet.getByRole("button", { name: "Title" }));
    await waitFor(() => expect(screen.getAllByTestId("group")).toHaveLength(3));
    expect(screen.getByTestId("grid")).toHaveAttribute("data-sort", "title asc");
  });

  it("selects by tapping once in selection mode", async () => {
    const { user, router } = setup();
    await screen.findByText("Water bill");
    await user.click(screen.getByRole("button", { name: "View options" }));
    await user.click(await screen.findByRole("button", { name: "Select" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await user.click(screen.getByText("Water bill"));
    expect(await screen.findByRole("toolbar", { name: "1 selected" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/documents");
    await user.click(screen.getByRole("button", { name: "Clear selection" }));
    await user.click(screen.getByText("Water bill"));
    expect(router.state.location.pathname).toBe("/documents/1");
  });

  it("refreshes the list and the names when it is pulled down", async () => {
    const { referenceData } = setup();
    const title = await screen.findByText("Water bill");
    get.mockClear();
    get.mockResolvedValue(makePage([ROWS[1]]));
    pullDown(title, 140);
    expect(await screen.findByText("1 document")).toBeInTheDocument();
    expect(lastListCall()).toContain("page=1");
    expect(referenceData.refresh).toHaveBeenCalledWith();
    // The toolbar does not scroll, and says nothing about where the list is.
    await waitFor(() => expect(screen.queryByRole("progressbar")).not.toBeInTheDocument());
    get.mockClear();
    pullDown(screen.getByLabelText("Search documents"), 140);
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(lastListCall()).toBeUndefined();
  });

  it("starts selecting with a long press, and does not open the document", async () => {
    const { router } = setup();
    const title = await screen.findByText("Water bill");
    fireEvent.pointerDown(title, { pointerType: "touch", isPrimary: true, clientX: 9, clientY: 9 });
    expect(await screen.findByRole("toolbar", { name: "1 selected" })).toBeInTheDocument();
    fireEvent.pointerUp(title);
    fireEvent.click(title);
    expect(router.state.location.pathname).toBe("/documents");
    expect(screen.getByRole("toolbar", { name: "1 selected" })).toBeInTheDocument();
  });
});
