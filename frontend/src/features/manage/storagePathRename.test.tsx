import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { api, ApiError } from "@/api/client";
import RequireAuth from "@/features/auth/RequireAuth";
import AuthProvider from "@/hooks/AuthProvider";
import NotifyProvider from "@/hooks/NotifyProvider";
import ThemeModeProvider from "@/hooks/ThemeModeProvider";
import AppLayout from "@/layouts/AppLayout";
import { makeBootstrap, makeStoragePath, NO_COUNTS } from "@/test/fixtures";
import type { Bootstrap } from "@/types";
import ManagePage from "./ManagePage";

const session = vi.hoisted(() => ({ end: () => {} }));
vi.mock("@/api/client", async (original) => ({
  ...(await (await import("@/test/apiMock")).mockClient(original)),
  onSessionEnded: (listener: () => void) => {
    session.end = listener;
    return () => {};
  },
}));
const get = vi.mocked(api.get);
const patch = vi.mocked(api.patch);

const KIM = makeBootstrap({ user: { id: 8, username: "kim", display_name: "Kim", is_superuser: false } });
const PATHS = [
  makeStoragePath(1, "Finance/Bank"),
  makeStoragePath(2, "Finance/Insurance"),
  makeStoragePath(3, "Finance/Taxes"),
];
let user: Bootstrap;
/** The renames on their way, each to be answered. */
let renames: { ok: () => Promise<void>; fail: (err: unknown) => Promise<void> }[];
/** Everything that was ever said. */
let said: string[];
let observer: MutationObserver;

beforeEach(() => {
  user = makeBootstrap();
  renames = [];
  said = [];
  get.mockReset().mockImplementation(async (path) => {
    if (path === "/bootstrap") return user;
    if (path === "/documents/counts") return NO_COUNTS;
    return { results: path === "/storage-paths" ? PATHS : [] };
  });
  patch.mockReset().mockImplementation(
    () =>
      new Promise((resolve, reject) =>
        renames.push({
          ok: () => act(async () => resolve({})),
          fail: (err) => act(async () => reject(err)),
        }),
      ),
  );
  observer = new MutationObserver(() =>
    said.push(...[...document.querySelectorAll('[role="alert"]')].map((node) => node.textContent ?? "")),
  );
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
});
afterEach(() => observer.disconnect());

const loads = () => get.mock.calls.filter(([path]) => path === "/storage-paths").length;
const fromAnotherTab = (message: object) =>
  act(async () => new BroadcastChannel("simplepaperless.session").postMessage(message));

/** The whole app as far as it matters, with the first of three renames on its way. */
async function startRename() {
  const router = createMemoryRouter(
    [
      { path: "/login", element: <p>the sign-in page</p> },
      {
        element: <RequireAuth><AppLayout /></RequireAuth>,
        children: [
          { path: "/documents", element: <p>the list</p> },
          { path: "/manage/:tab?", element: <ManagePage /> },
        ],
      },
    ],
    { initialEntries: ["/manage/storage-paths"] },
  );
  render(
    <ThemeModeProvider>
      <NotifyProvider>
        <AuthProvider><RouterProvider router={router} /></AuthProvider>
      </NotifyProvider>
    </ThemeModeProvider>,
  );
  const events = userEvent.setup();
  await events.click(await screen.findByRole("button", { name: "Rename folder Finance" }));
  const dialog = within(await screen.findByRole("dialog", { name: "Rename folder" }));
  const name = dialog.getByRole("textbox", { name: "Name" });
  await events.clear(name);
  await events.type(name, "Money");
  await events.click(dialog.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(renames).toHaveLength(1));
  return router;
}

it("stops without a word when the session ends", async () => {
  await startRename();
  await renames[0].ok();
  expect(renames).toHaveLength(2);
  const before = loads();
  patch.mockClear();
  // As the client does it: whoever listens hears of it before the caller gets the error.
  session.end();
  await renames[1].fail(new ApiError(401, "not_authenticated", "x"));
  expect(await screen.findByText("the sign-in page")).toBeInTheDocument();
  expect(patch).not.toHaveBeenCalled();
  expect(said).toEqual([]);
  expect(loads()).toBe(before);
});

it("sends nothing more after a sign-out in another tab", async () => {
  await startRename();
  patch.mockClear();
  await fromAnotherTab({ type: "signedOut", reason: "signedOut" });
  await renames[0].ok();
  expect(await screen.findByText("the sign-in page")).toBeInTheDocument();
  expect(patch).not.toHaveBeenCalled();
  expect(said).toEqual([]);
});

it("names no storage path on the sign-in page when an answer comes late", async () => {
  await startRename();
  await fromAnotherTab({ type: "signedOut", reason: "signedOut" });
  expect(await screen.findByText("the sign-in page")).toBeInTheDocument();
  await renames[0].fail(new ApiError(401, "not_authenticated", "x"));
  expect(said).toEqual([]);
});

it("renames nothing as another user who has taken over", async () => {
  await startRename();
  patch.mockClear();
  user = KIM;
  await fromAnotherTab({ type: "signedIn", userId: 8 });
  expect(await screen.findByText("the sign-in page")).toBeInTheDocument();
  await renames[0].ok();
  expect(patch).not.toHaveBeenCalled();
  expect(said).toEqual([]);
});

it("goes on when the page is left, and says how it went", async () => {
  const router = await startRename();
  await act(() => router.navigate("/documents"));
  expect(await screen.findByText("the list")).toBeInTheDocument();
  await renames[0].ok();
  await renames[1].ok();
  expect(screen.queryByText(/storage paths renamed/)).not.toBeInTheDocument();
  await renames[2].ok();
  expect(await screen.findByText("3 storage paths renamed")).toBeInTheDocument();
  expect(patch.mock.calls.map(([path, body]) => [path, body])).toEqual([
    ["/storage-paths/1", { name: "Money/Bank" }],
    ["/storage-paths/2", { name: "Money/Insurance" }],
    ["/storage-paths/3", { name: "Money/Taxes" }],
  ]);
});
