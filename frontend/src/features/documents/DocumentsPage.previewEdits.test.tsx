import { act, screen, waitFor, within } from "@testing-library/react";
import { api } from "@/api/client";
import { appEvents } from "@/lib/appEvents";
import { eye, get, openPreview, panel, resetGateway, ROWS, setup } from "@/test/documentsPage";
import { grid } from "@/test/documentsPageStubs";
import type { DocumentRow } from "@/types";
import { makePage, makeRow } from "./testRows";

// Opening, moving and closing the panel are in DocumentsPage.preview.test.tsx.

vi.mock("@/api/client", async (original) => (await import("@/test/apiMock")).mockClient(original));
vi.mock("@/components/filePreview/FilePreview", async () => ({
  default: (await import("@/test/documentsPageStubs")).FilePreviewStub,
}));
vi.mock("ag-grid-react", async () => ({ AgGridReact: (await import("@/test/documentsPageStubs")).GridStub }));

beforeEach(resetGateway);

describe("the preview", () => {
  /** The gateway with one document that others change too. */
  function serve(document: DocumentRow, listed: (path: string) => DocumentRow[]) {
    const server = { document };
    get.mockImplementation(async (path) =>
      path.startsWith("/documents?") ? makePage(listed(path)) : server.document,
    );
    vi.mocked(api.patch).mockReset().mockImplementation(async (_path, body) => {
      server.document = { ...server.document, ...(body as object) };
      return server.document as never;
    });
    return server;
  }

  it("keeps a document that an edit in the panel takes out of the list, until the filter changes", async () => {
    serve(ROWS[0], (path) => (path.includes("2") ? [ROWS[1]] : ROWS));
    const { user } = await openPreview({ route: "/documents?tags_any=1" });
    await user.click(screen.getByRole("button", { name: "Remove tag Inbox" }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith("/documents/1", { tags: [3] }));
    // The list follows: the row is gone from it, the title in the panel is the only one left.
    await waitFor(() => expect(screen.getAllByText("Water bill")).toHaveLength(1));
    expect(within(panel()!).getByRole("heading", { name: "Water bill" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Undo" })).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: /^Bank/ }));
    await waitFor(() => expect(panel()).not.toBeInTheDocument());
  });

  it("keeps the last document of the list too, but not once it is deleted", async () => {
    let inbox = [ROWS[0]];
    serve(ROWS[0], () => inbox);
    const { user } = await openPreview({ route: "/documents?tags_any=1" });
    inbox = [];
    await user.click(screen.getByRole("button", { name: "Remove tag Inbox" }));
    expect(await screen.findByText("No documents match")).toBeInTheDocument();
    // A panel that closes is still there while it slides out.
    await act(() => new Promise((resolve) => setTimeout(resolve, 500)));
    expect(within(panel()!).getByRole("heading", { name: "Water bill" })).toBeInTheDocument();
    act(() => appEvents.emit("documentsChanged", { ids: [1], deleted: true }));
    await waitFor(() => expect(panel()).not.toBeInTheDocument());
  });

  it("stays on a document that its button takes out of the inbox, and so out of the list", async () => {
    const server = serve(ROWS[0], () => [server.document, ROWS[1]].filter(({ tags }) => tags.includes(1)));
    const { user } = await openPreview({ route: "/documents?inbox=true" });
    vi.mocked(api.patch).mockImplementation(async () => {
      server.document = { ...server.document, tags: [3] };
      return server.document as never;
    });
    await user.click(within(panel()!).getByRole("button", { name: "Remove from inbox" }));
    expect(await screen.findByText("No documents match")).toBeInTheDocument();
    expect(within(panel()!).getByRole("heading", { name: "Water bill" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Undo" })).toBeInTheDocument();
  });

  const lastPatch = () => vi.mocked(api.patch).mock.calls.at(-1)?.[1];
  const addTag = async (user: Awaited<ReturnType<typeof openPreview>>["user"], name: RegExp) => {
    await user.click(screen.getByRole("button", { name: "Add tag" }));
    await user.click(await screen.findByRole("option", { name }));
    await user.keyboard("{Escape}");
  };

  it("does not remove a tag that was added elsewhere after the list was loaded", async () => {
    const server = serve({ ...ROWS[0], tags: [3] }, () => [{ ...ROWS[0], tags: [3] }]);
    const { user } = await openPreview();
    server.document = { ...server.document, tags: [3, 2] };
    await addTag(user, /^Inbox/);
    await waitFor(() => expect(lastPatch()).toEqual({ tags: [3, 2, 1] }));
  });

  it("keeps what the full page saved for a document that is not in the list any more", async () => {
    let inbox = [ROWS[0]];
    const server = serve(ROWS[0], () => inbox);
    const { user, router } = await openPreview({ route: "/documents?tags_any=1" });
    inbox = [];
    await user.click(screen.getByRole("button", { name: "Remove tag Inbox" }));
    await screen.findByText("No documents match");
    await user.click(screen.getByRole("button", { name: "Open" }));
    server.document = { ...server.document, tags: [3, 2] };
    act(() => appEvents.emit("documentsChanged", { ids: [1] }));
    await act(() => router.navigate("/documents?tags_any=1"));
    expect(await screen.findByRole("button", { name: "Remove tag Bank" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Remove tag Home" }));
    await waitFor(() => expect(lastPatch()).toEqual({ tags: [2] }));
  });

  describe("goes on from where the document was after an edit has moved it", () => {
    const LOOSE = [
      makeRow(10, { title: "In a folder", storage_path: 11, correspondent: 4 }),
      makeRow(11, { title: "After it", storage_path: 11, correspondent: 4 }),
      ...[6, 7, 8].map((id) => makeRow(id, { title: `Loose ${id}`, tags: [2] })),
    ];
    beforeEach(() => {
      grid.withApi = true;
    });
    afterEach(() => {
      grid.withApi = false;
    });

    async function start(prefs: object) {
      localStorage.setItem("simplepaperless.documents", JSON.stringify(prefs));
      const rows = new Map(LOOSE.map((row) => [row.id, row]));
      get.mockImplementation(async (path) =>
        path.startsWith("/documents?") ? makePage([...rows.values()]) : rows.get(Number(path.split("/").at(-1))),
      );
      const view = setup();
      await screen.findByText("Loose 7");
      await view.user.click(eye("Loose 7"));
      return {
        ...view,
        change: async (values: Partial<DocumentRow>) => {
          rows.set(7, { ...rows.get(7)!, ...values });
          act(() => appEvents.emit("documentsChanged", { ids: [7] }));
        },
        next: async () => {
          await view.user.click(within(panel()!).getByRole("button", { name: "Next document" }));
          return within(panel()!).getByRole("heading").textContent;
        },
      };
    }
    const headers = () => screen.queryAllByTestId("group").map((g) => g.textContent);

    it.each([true, false])("when folders were switched, from %s", async (storagePathFolders) => {
      const { user, change, next } = await start({ groupBy: "storage_path", storagePathFolders });
      await user.click(screen.getByRole("button", { name: "Group by: Storage path" }));
      await user.click(await screen.findByRole("menuitemcheckbox", { name: "Show as folders" }));
      await user.keyboard("{Escape}");
      await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
      await change({ storage_path: 11 });
      await waitFor(() => expect(headers()).toContain("No storage path2"));
      expect(await next()).toBe("Loose 8");
    });

    it("when it was grouped by something else", async () => {
      const { user, change, next } = await start({ groupBy: "tags" });
      await user.click(screen.getByRole("button", { name: "Group by: Tags" }));
      await user.click(await screen.findByRole("menuitemradio", { name: "Correspondent" }));
      await waitFor(() => expect(headers()).toContain("No correspondent3"));
      await change({ correspondent: 4 });
      await waitFor(() => expect(headers()).toContain("No correspondent2"));
      expect(await next()).toBe("Loose 8");
    });

    it("when its folder was closed while the grouping changed", async () => {
      const { user, change, next } = await start({
        groupBy: "tags",
        collapsed: { correspondent: ["__not_set__"] },
      });
      await user.click(screen.getByRole("button", { name: "Group by: Tags" }));
      await user.click(await screen.findByRole("menuitemradio", { name: "Correspondent" }));
      await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
      await user.click(await screen.findByRole("button", { name: "Expand No correspondent" }));
      await screen.findByText("Loose 8");
      await change({ correspondent: 4 });
      await waitFor(() => expect(headers()).toContain("No correspondent2"));
      expect(await next()).toBe("Loose 8");
    });
  });
});
