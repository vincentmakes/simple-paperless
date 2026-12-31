import { act, configure, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { ApiError } from "@/api/client";
import RequireAuth from "@/features/auth/RequireAuth";
import type { AuthValue } from "@/hooks/useAuth";
import AppLayout from "@/layouts/AppLayout";
import { get, resetGateway, ROWS } from "@/test/documentsPage";
import { ALL_PERMISSIONS, makeBootstrap, makeSavedView } from "@/test/fixtures";
import { returnAfter } from "@/test/returnToApp";
import { makeAuth, makeReferenceData, Providers, renderRoutes, type RenderOptions } from "@/test/render";
import type { SavedView } from "@/types";
import DocumentsLayout from "./DocumentsLayout";
import { makePage } from "./testRows";

// The saved view that opens when the app starts. With the real layout around the page, because the
// start belongs to the session and not to the page.

vi.mock("@/api/client", async (original) => (await import("@/test/apiMock")).mockClient(original));
vi.mock("@/components/filePreview/FilePreview", async () => ({
  default: (await import("@/test/documentsPageStubs")).FilePreviewStub,
}));
vi.mock("ag-grid-react", async () => ({ AgGridReact: (await import("@/test/documentsPageStubs")).GridStub }));

const TAXES = makeSavedView(3, "Taxes", {
  filters: { tags_any: [2] },
  ordering: "title",
  is_default: true,
  display: { group_by: "year" },
});
const OTHER = makeSavedView(7, "Other", { filters: { tags_any: [3] } });

/** The answers to the requests for the views: they wait until the test lets them go. */
let views: { answer: (...views: SavedView[]) => Promise<void>; fail: () => Promise<void> }[];

beforeEach(() => {
  resetGateway();
  views = [];
  get.mockImplementation((path) => {
    if (path === "/saved-views") {
      return new Promise((resolve, reject) => {
        views.push({
          answer: (...results) => act(async () => resolve({ count: results.length, results })),
          fail: () => act(async () => reject(new ApiError(502, "paperless_unreachable", "x"))),
        });
      });
    }
    return Promise.resolve(path.startsWith("/documents?") ? makePage(ROWS) : { results: [] });
  });
});
afterEach(() => vi.restoreAllMocks());

const ROUTES = [
  {
    element: <AppLayout />,
    children: [
      {
        path: "/documents",
        element: <DocumentsLayout />,
        children: [{ path: ":id", element: <p>an open document</p> }],
      },
      { path: "/manage", element: <p>manage</p> },
    ],
  },
];
const setup = ({ bootstrap, ...options }: RenderOptions = {}) =>
  renderRoutes(ROUTES, {
    route: "/documents",
    ...options,
    bootstrap: { default_view: 3, permissions: ALL_PERMISSIONS, ...bootstrap },
  });

/** What the list was asked for, in order. */
const lists = () => get.mock.calls.map(([path]) => path).filter((path) => path.startsWith("/documents?"));
const search = (router: ReturnType<typeof setup>["router"]) => router.state.location.search;
const leave = (name = "Taxes") => screen.findByRole("button", { name: `Leave view ${name}` });
const settle = () => act(async () => {});

describe("the default view", () => {
  it("opens with its filters, order and look, and nothing was asked for before", async () => {
    const { router } = setup();
    await settle();
    expect(views).toHaveLength(1);
    expect(lists()).toEqual([]);
    expect(screen.queryByText("Your archive is empty")).not.toBeInTheDocument();

    await views[0].answer(OTHER, TAXES);
    await leave();
    expect(search(router)).toBe("?tags_any=2&view=3");
    expect(await screen.findByTestId("grid")).toHaveAttribute("data-sort", "title asc");
    expect(screen.getAllByTestId("group").map((node) => node.textContent)).toContain("20251");
    // Grouped from the start, the list is loaded whole, without an order.
    expect(lists()).toEqual(["/documents?tags_any=2&page=1&page_size=500"]);
    expect(screen.queryByText("The list differs from this view.")).not.toBeInTheDocument();
  });

  it("opens in the strict mode of React too, which runs every effect twice", async () => {
    configure({ reactStrictMode: true });
    try {
      const { router } = setup();
      await settle();
      expect(lists()).toEqual([]);
      for (const request of views) await request.answer(TAXES);
      await leave();
      expect(search(router)).toBe("?tags_any=2&view=3");
      expect(new Set(lists())).toEqual(new Set(["/documents?tags_any=2&page=1&page_size=500"]));
    } finally {
      configure({ reactStrictMode: false });
    }
  });

  it("opens also when it has no filter", async () => {
    const { router, user } = setup();
    await views[0].answer({ ...TAXES, filters: {}, display: undefined });
    await user.click(await leave());
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Leave view/ })).not.toBeInTheDocument());
    await settle();
    expect(search(router)).toBe("");
  });

  it("opens the first time the list is shown, and takes the place of the bare list in the history", async () => {
    const { router, user } = setup({ route: "/manage" });
    await user.click(await screen.findByRole("link", { name: "Documents" }));
    await settle();
    expect(lists()).toEqual([]);
    await views[0].answer(TAXES);
    await leave();
    await act(() => router.navigate(-1));
    expect(await screen.findByText("manage")).toBeInTheDocument();
  });

  it.each([
    ["the view was left", async ({ user }: ReturnType<typeof setup>) => user.click(await leave())],
    [
      "everything was cleared",
      async ({ user }: ReturnType<typeof setup>) => {
        await leave();
        await user.click(screen.getAllByRole("button", { name: "Clear all" })[0]);
      },
    ],
  ])("does not come back after %s, nor on the way back from another page", async (_, leaveIt) => {
    const page = setup();
    await views[0].answer(TAXES);
    await leaveIt(page);
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Leave view/ })).not.toBeInTheDocument());
    await page.user.click(screen.getByRole("link", { name: "Manage" }));
    await screen.findByText("manage");
    await page.user.click(screen.getByRole("link", { name: "Documents" }));
    expect(await screen.findByTestId("grid")).toBeInTheDocument();
    await views.at(-1)!.answer(TAXES);
    await settle();
    expect(search(page.router)).toBe("");
    expect(lists().at(-1)).not.toContain("tags_any");
  });

  it("gives way to filters that are chosen while the views are on their way", async () => {
    const { router } = setup();
    await settle();
    await act(() => router.navigate("/documents?correspondents=4"));
    await waitFor(() => expect(lists()).toHaveLength(1));
    await views[0].answer(TAXES);
    await settle();
    expect(search(router)).toBe("?correspondents=4");
  });
});

describe("all documents are shown, without a word,", () => {
  const allDocuments = async (router: ReturnType<typeof setup>["router"]) => {
    expect(await screen.findByText("Water bill")).toBeInTheDocument();
    expect(lists()).toEqual(["/documents?ordering=-created&page=1&page_size=500"]);
    expect(search(router)).toBe("");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  };

  it("when the default is gone", async () => {
    const { router } = setup();
    await views[0].answer(OTHER);
    await allDocuments(router);
  });

  it("when the views cannot be loaded, and also once they are there", async () => {
    const { router } = setup();
    await views[0].fail();
    await allDocuments(router);
    returnAfter(31_000);
    await waitFor(() => expect(views).toHaveLength(2));
    await views[1].answer(TAXES);
    await settle();
    expect(search(router)).toBe("");
  });

  it("at once when there is no default: the documents do not wait for the views", async () => {
    const { router } = setup({ bootstrap: { default_view: null } });
    await allDocuments(router);
    await views[0].answer(TAXES);
    await settle();
    expect(search(router)).toBe("");
  });

  it("at once to somebody who may not see views", async () => {
    const { router } = setup({
      bootstrap: { permissions: ALL_PERMISSIONS.filter((p) => p !== "view_savedview") },
    });
    await allDocuments(router);
    expect(views).toHaveLength(0);
  });
});

describe("an address that asks for something else uses the start up", () => {
  it.each([
    ["a filter", "/documents?tags_any=3", "?tags_any=3"],
    ["a search", "/documents?query=bill", "?query=bill"],
    ["a period", "/documents?added_days=7", "?added_days=7"],
    ["another view", "/documents?view=7", "?view=7"],
  ])("with %s", async (_, route, expected) => {
    const page = setup({ route });
    await waitFor(() => expect(lists()).toHaveLength(1));
    await views[0].answer(TAXES, OTHER);
    await settle();
    expect(search(page.router)).toBe(expected);
    await page.user.click(screen.getByRole("link", { name: "Documents" }));
    await waitFor(() => expect(search(page.router)).toBe(""));
    await settle();
    expect(search(page.router)).toBe("");
  });

  it("with a document, also once that is closed", async () => {
    const { router } = setup({ route: "/documents/2" });
    // The list below it loads as ever.
    await waitFor(() => expect(lists()).toHaveLength(1));
    await views[0].answer(TAXES);
    await settle();
    expect(router.state.location).toMatchObject({ pathname: "/documents/2", search: "" });
    await act(() => router.navigate("/documents"));
    await waitFor(() => expect(screen.queryByText("an open document")).not.toBeInTheDocument());
    await settle();
    expect(search(router)).toBe("");
  });
});

it("opens for the next user of the browser too, whose start is another one", async () => {
  const signedInAs = (id: number, default_view: number) =>
    makeAuth({ bootstrap: makeBootstrap({ user: { ...makeBootstrap().user, id }, default_view }) });
  const router = createMemoryRouter(
    [
      { path: "/login", element: <p>login</p> },
      { ...ROUTES[0], element: <RequireAuth><AppLayout /></RequireAuth> },
    ],
    { initialEntries: ["/documents"] },
  );
  const app = (auth: AuthValue) => (
    <Providers auth={auth} referenceData={makeReferenceData()}>
      <RouterProvider router={router} />
    </Providers>
  );
  const { rerender } = render(app(signedInAs(3, 3)));
  await views[0].answer(TAXES, OTHER);
  await leave();
  rerender(app(makeAuth({ status: "signedOut", bootstrap: null, signedOutReason: "signedOut" })));
  expect(await screen.findByText("login")).toBeInTheDocument();
  rerender(app(signedInAs(8, 7)));
  await act(() => router.navigate("/documents"));
  await waitFor(() => expect(views).toHaveLength(2));
  await views[1].answer(TAXES, OTHER);
  await leave("Other");
});
