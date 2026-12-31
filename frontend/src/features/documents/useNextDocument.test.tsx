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
import { makeAuth, makeReferenceData, Providers, renderRoutes } from "@/test/render";
import type { DocumentRow } from "@/types";
import DocumentsLayout from "./DocumentsLayout";
import { NextDocumentContext, type NextAfter } from "./nextDocumentContext";
import { makePage, makeRow, REFERENCE } from "./testRows";
import { useNextDocument, type NextDocument, type NoteOpened } from "./useNextDocument";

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
const done = async ({ user }: View) => user.click(await overlay().findByRole("button", { name: "Remove from inbox" }));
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

it("goes to the first of the list from a document that was opened by its address", async () => {
  const view = start("/documents/2?inbox=true");
  await opened("Second");
  await screen.findByText("First");
  await done(view);
  await opened("First");
});

it("passes over what is not in the inbox, goes on at the top, and ends when nothing is left", async () => {
  rows.set(4, makeRow(4, { title: "Fourth", tags: [INBOX] }));
  rows.set(2, makeRow(2, { title: "Second", tags: [BANK] }));
  rows.set(3, makeRow(3, { title: "Third", tags: [HOME] }));
  rows.set(5, makeRow(5, { title: "Fifth", tags: [] }));
  const view = start("/documents");
  await view.user.click(await screen.findByText("Fourth"));
  await opened("Fourth");
  await done(view);
  await opened("First");
  await done(view);
  await listed(view);
  // All of them are still listed.
  expect(await screen.findByText("Fourth")).toBeInTheDocument();
});

it("passes over what the user may not change, below and at the top, and ends when nothing else is left", async () => {
  rows.set(1, makeRow(1, { title: "First", tags: [INBOX], user_can_change: false }));
  rows.set(4, makeRow(4, { title: "Fourth", tags: [INBOX], user_can_change: false }));
  rows.set(5, makeRow(5, { title: "Fifth", tags: [INBOX] }));
  const view = start();
  await view.user.click(await screen.findByText("Third"));
  await opened("Third");
  await done(view);
  await opened("Fifth");
  await done(view);
  await opened("Second");
  await done(view);
  await listed(view);
  // Both are still in the inbox, and listed.
  expect(await screen.findByText("First")).toBeInTheDocument();
  expect(screen.getByText("Fourth")).toBeInTheDocument();
});

it("forgets where a run has been once it is back at the list, also for the browser's Forward", async () => {
  const view = start();
  const list = within(screen.getByTestId("document-list"));
  await view.user.click(await screen.findByText("First"));
  await opened("First");
  await done(view);
  await opened("Second");
  await act(() => view.router.navigate(-1));
  await listed(view);
  await waitFor(() => expect(list.queryByText("First")).toBeNull());
  // The first is put back into the inbox, and the third is taken out elsewhere.
  rows.set(1, makeRow(1, { title: "First", tags: [INBOX, HOME] }));
  rows.set(3, makeRow(3, { title: "Third", tags: [HOME] }));
  act(() => appEvents.emit("documentsChanged", { ids: [1, 3] }));
  expect(await list.findByText("First")).toBeInTheDocument();
  await waitFor(() => expect(list.queryByText("Third")).toBeNull());
  await act(() => view.router.navigate(1));
  await opened("Second");
  await done(view);
  await opened("First");
});

it("goes down the list to the next one in the inbox", async () => {
  rows.set(2, makeRow(2, { title: "Second", tags: [BANK] }));
  const view = start("/documents");
  await view.user.click(await screen.findByText("First"));
  await opened("First");
  await done(view);
  await opened("Third");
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

it("does not take another row of the same document for the next one", async () => {
  store({ groupBy: "tags" });
  rows.set(1, makeRow(1, { title: "First", tags: [INBOX, BANK, HOME] }));
  rows.set(2, makeRow(2, { title: "Second", tags: [BANK] }));
  rows.set(3, makeRow(3, { title: "Third", tags: [HOME] }));
  const view = start("/documents");
  await screen.findAllByText("First");
  // Inbox 1, Bank 1 2, Home 1 3: other rows of it are above and below the one that is opened.
  await view.user.click(screen.getAllByText("First")[1]);
  await opened("First");
  await done(view);
  await listed(view);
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
  /** Those of them that are not in the inbox, by their rows. */
  let outside: number[];
  /** Those the user may not change. */
  let readOnly: number[];
  let nextAfter: NextAfter;
  let hook: () => NextDocument;
  const node = (rowIndex: number) => {
    const id = order[rowIndex];
    if (id === undefined) return undefined;
    const tags = outside.includes(id) ? [HOME] : [HOME, INBOX];
    return { rowIndex, data: makeRow(id, { tags, user_can_change: !readOnly.includes(id) }) };
  };
  const gridApi = {
    isDestroyed: () => false,
    getRowNode: (id: string) => node(order.indexOf(Number(id))),
    getDisplayedRowAtIndex: node,
    getDisplayedRowCount: () => order.length,
  } as unknown as GridApi;
  const mount = () => {
    const auth = makeAuth();
    const referenceData = makeReferenceData(REFERENCE);
    const provide = (source: NextAfter) => {
      nextAfter = source;
      return () => {};
    };
    const { result, rerender } = renderHook(({ open }) => useNextDocument(gridApi, open), {
      initialProps: { open: false },
      wrapper: ({ children }) => (
        <Providers auth={auth} referenceData={referenceData}>
          <NextDocumentContext.Provider value={{ nextAfter: () => null, provide }}>
            {children}
          </NextDocumentContext.Provider>
        </Providers>
      ),
    });
    hook = () => result.current;
    return rerender;
  };
  const openFrom = (id: number, known?: Parameters<NoteOpened>[1]) => {
    const rerender = mount();
    // As the page does it: the row is noted, and then the document opens.
    hook().noteOpened(at(id), known);
    rerender({ open: true });
    return { close: () => rerender({ open: false }), reopen: () => rerender({ open: true }) };
  };
  const at = (id: number) => ({ id, rowId: String(id) });
  const change = (id: number) => appEvents.emit("documentsChanged", { ids: [id] });
  beforeEach(() => {
    order = [1, 2, 3, 4];
    outside = [];
    readOnly = [];
  });

  it("is that of the grid now, for as long as the document is not touched", () => {
    openFrom(1);
    order = [1, 9, 2, 3];
    expect(nextAfter(1)).toBe(9);
  });

  it("begins at the top for a document that has no row, and goes on from there", () => {
    outside = [1];
    openFrom(4);
    expect([nextAfter(7), nextAfter(7), nextAfter(2)]).toEqual([2, 2, 3]);
  });

  it("is the one from before when a change has moved the document", () => {
    openFrom(1);
    order = [2, 3, 1, 4];
    change(1);
    expect(nextAfter(1)).toBe(2);
  });

  it("goes from the last one to the first above, also when a change has moved it there", () => {
    outside = [1];
    openFrom(4);
    expect(nextAfter(4)).toBe(2);
    order = [4, 1, 2, 3];
    change(4);
    expect(nextAfter(4)).toBe(2);
    outside = [1, 2, 3];
    expect(nextAfter(4)).toBeNull();
  });

  it("goes on from the one that was next when that has left the inbox meanwhile", () => {
    openFrom(2);
    outside = [3];
    order = [2, 1, 3, 5, 4];
    change(2);
    expect(nextAfter(2)).toBe(5);
    // Nothing below it: the top, where the open one itself is.
    outside = [3, 4, 5];
    expect(nextAfter(2)).toBe(1);
  });

  it("goes on from the next row of the preview, also when that is not in the inbox", () => {
    outside = [3];
    order = [2, 1, 3, 4];
    openFrom(2, { next: at(3), changed: true });
    expect(nextAfter(2)).toBe(4);
  });

  it("goes by the grid when the one that was next is gone as well", () => {
    openFrom(1);
    order = [1, 3, 4];
    change(1);
    expect(nextAfter(1)).toBe(3);
  });

  it("starts at the top when neither its row nor the next one is there any more", () => {
    openFrom(3);
    order = [1, 2];
    expect(nextAfter(3)).toBe(1);
  });

  // Their rows still say so: the list has not heard of the change yet.
  it("does not come back to those it has just been through", () => {
    openFrom(3);
    expect([nextAfter(3), nextAfter(4), nextAfter(1), nextAfter(2), nextAfter(2)]).toEqual([4, 1, 2, null, null]);
  });

  it("does come back to them after the document was closed", () => {
    const { close, reopen } = openFrom(3);
    expect([nextAfter(3), nextAfter(4)]).toEqual([4, 1]);
    close();
    reopen();
    // No place is left: from the top, with the third one in it again.
    expect([nextAfter(1), nextAfter(2)]).toEqual([2, 3]);
  });

  it("leaves out those the user may not change, below, at the top and when there is no other", () => {
    readOnly = [1, 3];
    openFrom(2);
    expect(nextAfter(2)).toBe(4);
    openFrom(4);
    expect(nextAfter(4)).toBe(2);
    readOnly = [1, 2, 3];
    openFrom(4);
    expect(nextAfter(4)).toBeNull();
  });

  it("can be asked again after a request that failed, and goes on from the answer", () => {
    openFrom(1);
    expect([nextAfter(1), nextAfter(1), nextAfter(2), nextAfter(3), nextAfter(4)]).toEqual([2, 2, 3, 4, null]);
  });

  describe("for the preview", () => {
    /** The button is pressed: the panel is at this row, and Next would lead to `next`. */
    const press = (id: number, next: number | null, through: number[] = [], changed = false) =>
      hook().noteLeaving(at(id), { next: next === null ? null : at(next), changed }, through);
    /** The answer is there. */
    const answer = (id: number, through: number[] = []) => hook().rowAfter(id, [...through, id])?.id ?? null;
    beforeEach(() => {
      mount();
    });

    it("is the next one below in the inbox, else the first from the top, and none at the end", () => {
      outside = [2];
      press(1, 2);
      expect(answer(1)).toBe(3);
      press(4, null);
      expect(answer(4)).toBe(1);
      outside = [1, 2, 3];
      press(4, null);
      expect(answer(4)).toBeNull();
    });

    it("answers with the row, as the grid has it", () => {
      press(1, 2);
      expect(hook().rowAfter(1, [1])).toEqual(node(1)!.data);
    });

    it("passes over what the user may not change, and what it has been through", () => {
      readOnly = [1];
      press(3, 4, [2]);
      expect(answer(3, [2])).toBe(4);
      press(4, null, [2, 3]);
      expect(answer(4, [2, 3])).toBeNull();
    });

    it("is the one from before the request, wherever the rows have moved since", () => {
      press(1, 2);
      order = [3, 2, 1, 4];
      change(1);
      expect(answer(1)).toBe(2);
    });

    it("is asked for again when the one that was named has left the inbox, or the list", () => {
      press(1, 2);
      outside = [2];
      change(1);
      expect(answer(1)).toBe(3);
      outside = [];
      press(1, 2);
      order = [1, 3, 4];
      expect(answer(1)).toBe(3);
    });

    it("does not mix up two that are on their way, and knows none that was not noted", () => {
      press(1, 2);
      press(3, 4);
      expect([answer(1), answer(3), answer(3)]).toEqual([2, 4, null]);
    });

    it("leaves the run of the open document alone", () => {
      openFrom(1);
      press(3, 4);
      expect(answer(3)).toBe(4);
      expect(nextAfter(1)).toBe(2);
    });
  });
});
