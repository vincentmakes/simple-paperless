import { screen, waitFor, within } from "@testing-library/react";
import { api } from "@/api/client";
import { READ_ONLY } from "@/test/fixtures";
import { setViewportWidth } from "@/test/matchMedia";
import { renderRoutes, type RenderOptions } from "@/test/render";
import AppLayout from "./AppLayout";

const openUpload = vi.hoisted(() => vi.fn());
vi.mock("@/api/client", async (original) =>
  (await import("@/test/apiMock")).mockClient(original),
);
vi.mock("@/features/upload/UploadProvider", () => ({
  UploadProvider: ({ children }: { children: React.ReactNode }) => children,
  useUpload: () => ({ openUpload }),
}));

function setup(width: number, options: RenderOptions = {}) {
  setViewportWidth(width);
  return renderRoutes(
    [{ element: <AppLayout />, children: [{ path: "*", element: <p>page</p> }] }],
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
