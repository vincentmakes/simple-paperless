import { screen, waitFor } from "@testing-library/react";
import { api } from "@/api/client";
import { renderRoutes } from "@/test/render";
import { routes } from "./routes";

vi.mock("@/api/client", async (original) =>
  (await import("@/test/apiMock")).mockClient(original),
);
beforeEach(() => {
  vi.mocked(api.get).mockResolvedValue({ results: [] });
});

it.each([
  ["/", "Documents"],
  ["/documents/41", "#41"],
  ["/manage", "Manage"],
  ["/manage/tags", "Manage"],
  ["/settings", "Settings"],
])("%s shows %s", async (route, heading) => {
  renderRoutes(routes, { route });
  expect(await screen.findByRole("heading", { name: heading, level: 1 })).toBeInTheDocument();
});

it("has a page for an unknown address", async () => {
  renderRoutes(routes, { route: "/nowhere" });
  expect(await screen.findByText("Page not found")).toBeInTheDocument();
});

it("asks a visitor to sign in first", async () => {
  const { router } = renderRoutes(routes, {
    route: "/manage/tags",
    auth: { status: "signedOut", bootstrap: null },
  });
  expect(await screen.findByLabelText("Username")).toBeInTheDocument();
  await waitFor(() => expect(router.state.location.search).toBe("?next=%2Fmanage%2Ftags"));
});
