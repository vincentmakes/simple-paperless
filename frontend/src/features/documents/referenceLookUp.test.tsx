import { screen, waitFor } from "@testing-library/react";
import { api } from "@/api/client";
import { UploadProvider } from "@/features/upload/UploadProvider";
import ReferenceDataProvider from "@/hooks/ReferenceDataProvider";
import { makeStoragePath } from "@/test/fixtures";
import { setViewportWidth } from "@/test/matchMedia";
import { renderWithProviders } from "@/test/render";
import type { DocumentRow, StoragePath } from "@/types";
import DocumentsPage from "./DocumentsPage";
import { makePage, makeRow } from "./testRows";
import ViewDisplaysProvider from "./views/ViewDisplaysProvider";

vi.mock("@/api/client", async (original) => (await import("@/test/apiMock")).mockClient(original));
/** Only the names of the groups matter here. */
vi.mock("ag-grid-react", () => ({
  AgGridReact: ({ rowData }: { rowData: { __group?: { label: string } }[] }) => (
    <p data-testid="groups">{rowData.flatMap((row) => row.__group?.label ?? []).join("|")}</p>
  ),
}));

const get = vi.mocked(api.get);
let paths: StoragePath[];
let rows: DocumentRow[];
let answerPaths: (() => void) | null;
beforeEach(() => {
  paths = [makeStoragePath(11, "Finance/Bank")];
  rows = [makeRow(1, { storage_path: 11 })];
  answerPaths = null;
  localStorage.setItem("simplepaperless.documents", JSON.stringify({ groupBy: "storage_path", storagePathFolders: false }));
  get.mockReset().mockImplementation(async (path) => {
    if (path.startsWith("/documents?")) return makePage(rows);
    if (path !== "/storage-paths") return { results: [] };
    if (asked() > 2) await new Promise<void>((resolve) => (answerPaths = resolve));
    return { results: paths };
  });
});
const asked = () => get.mock.calls.filter(([path]) => path === "/storage-paths").length;

const setup = () =>
  renderWithProviders(
    <ReferenceDataProvider>
      <UploadProvider>
        <ViewDisplaysProvider>
          <DocumentsPage />
        </ViewDisplaysProvider>
      </UploadProvider>
    </ReferenceDataProvider>,
    { route: "/documents" },
  );
const groups = () => screen.getByTestId("groups").textContent;

it("reloads the names with the documents", async () => {
  const { user } = setup();
  await waitFor(() => expect(groups()).toBe("Finance/Bank"));
  paths = [makeStoragePath(11, "Finance/Giro")];
  await user.click(screen.getByRole("button", { name: "Refresh" }));
  await waitFor(() => expect(groups()).toBe("Finance/Giro"));
  expect(asked()).toBe(2);
});

it("reloads the names on a phone too", async () => {
  setViewportWidth(390);
  const { user } = setup();
  await waitFor(() => expect(groups()).toBe("Finance/Bank"));
  await user.click(screen.getByRole("button", { name: "View options" }));
  await user.click(await screen.findByRole("button", { name: "Refresh" }));
  await waitFor(() => expect(asked()).toBe(2));
});

it("calls the group of unknown storage paths hidden only when all have been looked for", async () => {
  rows = [makeRow(1, { storage_path: 98 })];
  const { user } = setup();
  await waitFor(() => expect(groups()).toBe("Not visible to you"));
  expect(asked()).toBe(2);

  rows = [makeRow(1, { storage_path: 98 }), makeRow(2, { storage_path: 99 })];
  await user.click(screen.getByRole("button", { name: "Refresh" }));
  await waitFor(() => expect(groups()).toBe("Loading…"));
  paths = [makeStoragePath(99, "Garden")];
  answerPaths!();
  await waitFor(() => expect(groups()).toBe("Garden|Not visible to you"));
});
