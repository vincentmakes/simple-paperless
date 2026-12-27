import { screen, waitFor } from "@testing-library/react";
import { api, ApiError } from "@/api/client";
import { makePage, makeRow } from "@/features/documents/testRows";
import { renderRoutes } from "@/test/render";
import type { DocumentDetail } from "@/types";
import { routes } from "./routes";

vi.mock("@/api/client", async (original) =>
  (await import("@/test/apiMock")).mockClient(original),
);
vi.mock("@/components/filePreview/FilePreview", () => ({ default: () => <p>the preview</p> }));

const bill: DocumentDetail = {
  ...makeRow(41, { title: "Electricity bill" }),
  content: "",
  archived_file_name: null,
  owner: null,
  notes: [],
};
const answers: Record<string, unknown> = {
  "/documents": makePage([bill]),
  "/documents/41": bill,
};
beforeEach(() => {
  vi.mocked(api.get).mockImplementation(async (path) => {
    const answer = answers[path.split("?")[0]];
    if (!answer) throw new ApiError(404, "not_found", path);
    return answer;
  });
});

it.each([
  ["/", "Documents"],
  ["/documents/41", "Electricity bill"],
  ["/manage", "Manage"],
  ["/manage/tags", "Manage"],
  ["/settings", "Settings"],
])("%s shows %s", async (route, heading) => {
  renderRoutes(routes, { route });
  // The first visit to a page also loads its code, the grid library included.
  expect(
    await screen.findByRole("heading", { name: heading, level: 1 }, { timeout: 10_000 }),
  ).toBeInTheDocument();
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
