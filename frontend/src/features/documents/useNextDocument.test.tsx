import { act, renderHook, screen, waitFor, within } from "@testing-library/react";
import type { GridApi } from "ag-grid-community";
import { api } from "@/api/client";
import DocumentDetailPage from "@/features/document-detail/DocumentDetailPage";
import { UploadProvider } from "@/features/upload/UploadProvider";
import { appEvents } from "@/lib/appEvents";
import { eye, get, panel, resetGateway, store } from "@/test/documentsPage";
import { grid } from "@/test/documentsPageStubs";
import { ALL_PERMISSIONS } from "@/test/fixtures";
import { setViewportWidth } from "@/test/matchMedia";
import { renderRoutes } from "@/test/render";
import type { DocumentRow } from "@/types";
import DocumentsLayout from "./DocumentsLayout";
import { NextDocumentContext, type NextAfter } from "./nextDocumentContext";
import { makePage, makeRow, REFERENCE } from "./testRows";
import { useNextDocument } from "./useNextDocument";

// The list, the document over it and what is between them. The document page alone is in
// DocumentDetailPage.test.tsx.

vi.mock("@/api/client", async (original) => (await import("@/test/apiMock")).mockClient(original));
vi.mock("@/components/filePreview/FilePreview", async () => ({
  default: (await import("@/test/documentsPageStubs")).FilePreviewStub,
}));
vi.mock("ag-grid-react", async () => ({ AgGridReact: (await import("@/test/documentsPageStubs")).GridStub }));

const [INBOX, BANK, HOME] = [1, 2, 3];
let rows: Map<number, DocumentRow>;

beforeEach(() => {
  resetGateway();
  grid.withApi = true;
  rows = new Map(
    [
      makeRow(1, { title: "First", tags: [INBOX, HOME] }),
      makeRow(2, { title: "Second", tags: [INBOX, BANK] }),
      makeRow(3, { title: "Third", tags: [INBOX, HOME] }),
    ].map((row) => [row.id, row]),
  );
  get.mockImplementation(async (path) => {
    if (!path.startsWith("/documents?")) {
      return { ...rows.get(Number(path.split("/").at(-1)))!, content: "", notes: [], owner: 3 };
    }
    const tag = path.includes("inbox=true") ? INBOX : path.includes("tags_any=3") ? HOME : null;
    return makePage([...rows.values()].filter(({ tags }) => tag === null || tags.includes(tag)));
  });
  vi.mocked(api.patch).mockReset().mockImplementation(async (path, body) => {
    const { remove_inbox_tags: done, ...change } = body as Record<string, unknown>;
    const id = Number(path.split("/").at(-1));
    const row = { ...rows.get(id)!, ...change, modified: "2026-02-01T00:00:00Z" };
    if (done) row.tags = row.tags.filter((tag) => tag !== INBOX);
    rows.set(id, row);
    return { ...row, content: "", notes: [], owner: 3 } as never;
  });
});
afterEach(() => {
  grid.withApi = false;
});

const start = (route = "/documents?inbox=true") =>
  renderRoutes(
    [
      {
        path: "/documents",
        element: (
          <UploadProvider>
            <DocumentsLayout />
          </UploadProvider>
        ),
        children: [{ path: ":id", element: <DocumentDetailPage /> }],
      },
    ],
    {
      route,
      reference: REFERENCE,
      bootstrap: { permissions: ALL_PERMISSIONS.filter((p) => !p.endsWith("_savedview")) },
    },
  );
type View = ReturnType<typeof start>;
const overlay = () => within(screen.getByTestId("document-overlay"));
const opened = async (title: string) => {
  await waitFor(() => expect(overlay().getByRole("heading", { level: 1 })).toHaveTextContent(title));
};
const done = async ({ user }: View) => user.click(await overlay().findByRole("button", { name: "Done" }));
const listed = async ({ router }: View) => {
  await waitFor(() => expect(screen.queryByTestId("document-overlay")).not.toBeInTheDocument());
  expect(router.state.location.pathname + router.state.location.search).toMatch(/^\/documents(\?|$)/);
};

it.each([1280, 390])("goes through the inbox to its end, at a width of %i", async (width) => {
  act(() => setViewportWidth(width));
  const view = start();
  await view.user.click(await screen.findByText("First"));
  await opened("First");
  await done(view);
  await opened("Second");
  expect(view.router.state.location.search).toBe("?inbox=true");
  await done(view);
  await opened("Third");
  await done(view);
  await listed(view);
  expect(await screen.findByText("No documents match")).toBeInTheDocument();
});

it("returns to the list from a document that was opened by its address", async () => {
  const view = start("/documents/1?inbox=true");
  await opened("First");
  await screen.findByText("Second");
  await done(view);
  await listed(view);
});

it("goes on in the group the document was opened from", async () => {
  store({ groupBy: "tags" });
  const view = start("/documents");
  await screen.findAllByText("First");
  // Inbox 1 2 3, Bank 2, Home 1 3: the second row of the first document is in Home.
  await view.user.click(screen.getAllByText("First")[1]);
  await opened("First");
  await done(view);
  await opened("Third");
});

it("goes on from where the document was after a save has taken its row away", async () => {
  const view = start("/documents?tags_any=3");
  await view.user.click(await screen.findByText("First"));
  await opened("First");
  // Home, the last chip, goes; the document stays in the inbox.
  await view.user.click(overlay().getByRole("combobox", { name: "Tags" }));
  await view.user.keyboard("{Backspace}{Escape}");
  await view.user.click(overlay().getByRole("button", { name: "Save" }));
  await waitFor(() => expect(rows.get(1)?.tags).toEqual([INBOX]));
  await waitFor(() => expect(within(screen.getByTestId("document-list")).queryByText("First")).toBeNull());
  await done(view);
  await opened("Third");
});

it("goes on from where the document was after a save has moved its row", async () => {
  store({ groupBy: "correspondent" });
  rows = new Map([[1, 4], [2, 4], [3, 3]].map(([id, correspondent]) => [
    id,
    makeRow(id, { title: ["First", "Second", "Third"][id - 1], tags: [INBOX], correspondent }),
  ]));
  const view = start("/documents");
  await view.user.click(await screen.findByText("First"));
  await opened("First");
  const order = () =>
    within(screen.getByTestId("document-list")).getAllByText(/^(First|Second|Third)$/).map((x) => x.textContent);
  expect(order()).toEqual(["First", "Second", "Third"]);
  await view.user.click(overlay().getByRole("combobox", { name: "Correspondent" }));
  await view.user.click(await screen.findByRole("option", { name: /Zenith/ }));
  await view.user.click(overlay().getByRole("button", { name: "Save" }));
  // From here, the row after it would be the third.
  await waitFor(() => expect(order()).toEqual(["Second", "First", "Third"]));
  await done(view);
  await opened("Second");
});

it("goes on like the preview it was opened from", async () => {
  const view = start("/documents");
  await screen.findByText("First");
  await view.user.click(eye("First"));
  await view.user.click(within(panel()!).getByRole("button", { name: "Open" }));
  await opened("First");
  await done(view);
  await opened("Second");
});

describe("the order that counts", () => {
  /** The ids on screen, in the order of the grid. */
  let order: number[];
  let nextAfter: NextAfter;
  const node = (rowIndex: number) =>
    order[rowIndex] === undefined ? undefined : { rowIndex, data: makeRow(order[rowIndex]) };
  const gridApi = {
    isDestroyed: () => false,
    getRowNode: (id: string) => node(order.indexOf(Number(id))),
    getDisplayedRowAtIndex: node,
    getDisplayedRowCount: () => order.length,
  } as unknown as GridApi;
  const openFrom = (id: number) => {
    const provide = (source: NextAfter) => {
      nextAfter = source;
      return () => {};
    };
    const { result } = renderHook(() => useNextDocument(gridApi), {
      wrapper: ({ children }) => (
        <NextDocumentContext.Provider value={{ nextAfter: () => null, provide }}>
          {children}
        </NextDocumentContext.Provider>
      ),
    });
    result.current({ id, rowId: String(id) });
  };
  const change = (id: number) => appEvents.emit("documentsChanged", { ids: [id] });
  beforeEach(() => {
    order = [1, 2, 3, 4];
  });

  it("is that of the grid now, for as long as the document is not touched", () => {
    openFrom(1);
    order = [1, 9, 2, 3];
    expect([nextAfter(1), nextAfter(7)]).toEqual([9, null]);
  });

  it("is the one from before when a change has moved the document", () => {
    openFrom(1);
    order = [2, 3, 1, 4];
    change(1);
    expect(nextAfter(1)).toBe(2);
  });

  it("ends where it ended, also when the last document has moved to the top", () => {
    openFrom(4);
    order = [4, 1, 2, 3];
    change(4);
    expect(nextAfter(4)).toBeNull();
  });

  it("goes by the grid when the one that was next is gone as well", () => {
    openFrom(1);
    order = [1, 3, 4];
    change(1);
    expect(nextAfter(1)).toBe(3);
  });

  it("can be asked again after a save that failed, and goes on from the answer", () => {
    openFrom(1);
    expect([nextAfter(1), nextAfter(1), nextAfter(2), nextAfter(3), nextAfter(4)]).toEqual([2, 2, 3, 4, null]);
  });
});
