import { act, screen, waitFor, within } from "@testing-library/react";
import { useContext } from "react";
import { api, ApiError } from "@/api/client";
import ManagePage from "@/features/manage/ManagePage";
import { AppStartContext } from "@/hooks/appStart";
import { useNotify } from "@/hooks/useNotify";
import i18n from "@/i18n";
import { makeTag, READ_ONLY } from "@/test/fixtures";
import { setViewportWidth } from "@/test/matchMedia";
import { renderRoutes, type RenderOptions } from "@/test/render";
import { returnAfter } from "@/test/returnToApp";
import AppLayout from "./AppLayout";

const openUpload = vi.hoisted(() => vi.fn());
vi.mock("@/api/client", async (original) =>
  (await import("@/test/apiMock")).mockClient(original),
);
vi.mock("@/features/upload/UploadProvider", () => ({
  UploadProvider: ({ children }: { children: React.ReactNode }) => children,
  useUpload: () => ({ openUpload }),
}));

function setup(width: number, options: RenderOptions = {}, page = <p>page</p>) {
  setViewportWidth(width);
  return renderRoutes(
    [{ element: <AppLayout />, children: [{ path: "/manage/:tab", element: page }, { path: "*", element: page }] }],
    { route: "/documents", ...options },
  );
}
const nav = () => screen.getByRole("navigation", { name: "Main navigation" });
const linkNames = () => within(nav()).getAllByRole("link").map((l) => l.textContent);

beforeEach(() => {
  openUpload.mockReset();
  vi.mocked(api.get).mockResolvedValue({ results: [] });
});

it("has its navigation on top on a desktop, with the current page marked", async () => {
  const { user } = setup(1280, { route: "/documents/4" });
  expect(linkNames()).toEqual(["Documents", "Manage"]);
  expect(screen.getByRole("link", { name: "Documents" })).toHaveAttribute("aria-current", "page");
  expect(screen.getByRole("link", { name: "Manage" })).not.toHaveAttribute("aria-current");
  await user.click(screen.getByRole("button", { name: "Upload" }));
  expect(openUpload).toHaveBeenCalledWith();
});

describe("on return to the app", () => {
  afterEach(() => vi.restoreAllMocks());
  const asked = (path: string) => vi.mocked(api.get).mock.calls.filter(([p]) => p === path).length;

  it.each(["/manage/tags", "/settings"])("loads tags and the like again on %s", async (route) => {
    vi.mocked(api.get).mockClear();
    setup(1280, { route });
    await waitFor(() => expect([asked("/tags"), asked("/documents/counts")]).toEqual([1, 1]));
    returnAfter(29_000);
    expect(asked("/tags")).toBe(1);
    returnAfter(31_000);
    await waitFor(() => expect([asked("/tags"), asked("/documents/counts")]).toEqual([2, 2]));
  });

  it("keeps the lists without a word when they cannot be loaded", async () => {
    vi.mocked(api.get).mockResolvedValue({ results: [makeTag(1, "Invoice")] });
    setup(1280, { route: "/manage/tags" }, <ManagePage />);
    expect(await screen.findByText("Invoice")).toBeInTheDocument();
    vi.mocked(api.get).mockClear().mockRejectedValue(new ApiError(0, "network_error", "x"));
    returnAfter(31_000);
    await act(async () => {});
    expect(asked("/tags")).toBe(1);
    expect(screen.getByText("Invoice")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it.each(["/documents", "/documents/4"])("leaves it to the page on %s, which does it itself", async (route) => {
    vi.mocked(api.get).mockClear();
    setup(1280, { route });
    await waitFor(() => expect(asked("/tags")).toBe(1));
    returnAfter(31_000);
    await act(async () => {});
    expect(asked("/tags")).toBe(1);
  });
});

it("is starting until a page says that it is done, and stays so on the pages after it", async () => {
  function Page() {
    const { pending, done } = useContext(AppStartContext);
    return <button onClick={done}>{pending ? "starting" : "started"}</button>;
  }
  const { user, router, unmount } = setup(1280, { route: "/manage/tags" }, <Page />);
  await act(() => router.navigate("/documents"));
  await user.click(screen.getByRole("button", { name: "starting" }));
  await act(() => router.navigate("/settings"));
  expect(screen.getByRole("button", { name: "started" })).toBeInTheDocument();
  // The layout goes with the session, and so does this.
  unmount();
  setup(1280, {}, <Page />);
  expect(screen.getByRole("button", { name: "starting" })).toBeInTheDocument();
});

it("toggles the theme", async () => {
  const { user } = setup(1280);
  await user.click(screen.getByRole("button", { name: "Switch to dark theme" }));
  expect(await screen.findByRole("button", { name: "Switch to light theme" })).toBeInTheDocument();
});

it("has a bottom navigation and a floating upload button on a phone", async () => {
  const { user } = setup(390);
  expect(linkNames()).toEqual(["Documents", "Manage", "Settings"]);
  expect(screen.queryByRole("button", { name: "Upload" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Upload documents" }));
  expect(openUpload).toHaveBeenCalledTimes(1);
});

it.each(["/manage", "/settings", "/documents/4"])("has no floating button on %s", (route) => {
  setup(390, { route });
  expect(screen.queryByRole("button", { name: "Upload documents" })).not.toBeInTheDocument();
});

it.each([1280, 390])("hides uploading at %ipx from those who may not", (width) => {
  setup(width, { bootstrap: { permissions: READ_ONLY } });
  expect(screen.queryByRole("button", { name: /^Upload/ })).not.toBeInTheDocument();
});

it("shows who is signed in where, and signs out", async () => {
  const { user, auth, router } = setup(1280);
  await user.click(screen.getByRole("button", { name: "Open user menu for Alex Doe" }));
  expect(await screen.findByText("paperless.example.com")).toBeInTheDocument();
  expect(screen.getByText("Version 0.0.0-test")).toBeInTheDocument();
  await user.click(screen.getByRole("menuitem", { name: "Settings" }));
  expect(router.state.location.pathname).toBe("/settings");
  await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
  await user.click(screen.getByRole("button", { name: /user menu/ }));
  await user.click(await screen.findByRole("menuitem", { name: "Sign out" }));
  expect(auth.logout).toHaveBeenCalledTimes(1);
});

it("keeps a message on screen when the language changes, and takes it along when it goes", async () => {
  const seen = new Set<unknown>();
  function Page() {
    const notify = useNotify();
    seen.add(notify);
    return <button onClick={() => notify.success("Letter saved")}>save</button>;
  }
  const { user, router } = renderRoutes(
    [
      { path: "/login", element: <p>login</p> },
      { element: <AppLayout />, children: [{ path: "*", element: <Page /> }] },
    ],
    { route: "/documents" },
  );
  await user.click(await screen.findByRole("button", { name: "save" }));
  expect(await screen.findByText("Letter saved")).toBeInTheDocument();
  // Choosing the current language again counts as a change too, so useNotify() is made anew,
  // while the texts that this test looks for stay English.
  await act(async () => void (await i18n.changeLanguage("en")));
  expect(seen.size).toBe(2);
  expect(screen.getByText("Letter saved")).toBeInTheDocument();

  await act(() => router.navigate("/login"));
  expect(await screen.findByText("login")).toBeInTheDocument();
  expect(screen.queryByText("Letter saved")).not.toBeInTheDocument();
});
