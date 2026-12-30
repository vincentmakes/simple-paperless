import { screen, within } from "@testing-library/react";
import { api } from "@/api/client";
import DocumentsPage from "@/features/documents/DocumentsPage";
import { makePage, makeRow, REFERENCE } from "@/features/documents/testRows";
import ViewDisplaysProvider from "@/features/documents/views/ViewDisplaysProvider";
import { UploadProvider } from "@/features/upload/UploadProvider";
import { ALL_PERMISSIONS } from "./fixtures";
import { renderWithProviders, type RenderOptions } from "./render";

/**
 * The documents page as its tests see it: three documents, a gateway that serves them, and the ways
 * to render the page and to read it. The tests are in several files, `DocumentsPage*.test.tsx` in
 * `features/documents/`, so that they run side by side: in one file they took as long as all the
 * other tests of the client together. Each file mocks the client and the two stubs of
 * `documentsPageStubs.tsx`, and calls `beforeEach(resetGateway)`.
 */

export const ROWS = [
  makeRow(1, { title: "Water bill", tags: [1, 3], correspondent: 4, document_type: 6 }),
  makeRow(2, { title: "Tax letter", tags: [2], created: "2025-03-01" }),
  makeRow(3, { title: "Old scan", created: "2024-03-01", user_can_change: false }),
];

/** `/documents/<id>` */
const rowAt = (path: string) => ROWS.find(({ id }) => path === `/documents/${id}`);

export const get = vi.mocked(api.get);
export const post = vi.mocked(api.post);
export const lastListCall = () =>
  get.mock.calls.map(([path]) => path).filter((path) => path.startsWith("/documents?")).at(-1);

/** Before each test: the gateway with the three documents, and nothing that the test before asked for. */
export function resetGateway() {
  // One of the rows for the preview, which reads its document; the page for all else.
  get.mockReset().mockImplementation(async (path) => rowAt(path) ?? makePage(ROWS));
  post.mockReset().mockResolvedValue({ task_id: null });
}

/** Saved views have a test of their own, `views/savedViews.test.tsx`; here nobody may see any. */
export const setup = ({ bootstrap, ...options }: RenderOptions = {}) =>
  renderWithProviders(
    <UploadProvider>
      <ViewDisplaysProvider>
        <DocumentsPage />
      </ViewDisplaysProvider>
    </UploadProvider>,
    {
      route: "/documents",
      reference: REFERENCE,
      ...options,
      bootstrap: {
        ...bootstrap,
        permissions: (bootstrap?.permissions ?? ALL_PERMISSIONS).filter((p) => !p.endsWith("_savedview")),
      },
    },
  );
/** With a limit of three, a list of more documents is loaded while scrolling. */
export const UP_TO_3: RenderOptions = { bootstrap: { limits: { max_upload_mb: 1, max_documents: 3 } } };
export const store = (prefs: object) => localStorage.setItem("simplepaperless.documents", JSON.stringify(prefs));
export const rowTexts = () => screen.getAllByTestId("row").map((row) => row.textContent);

// The preview beside the list.

const rowOf = (title: string) =>
  within(screen.getAllByText(title).map((x) => x.closest<HTMLElement>("[data-testid=row]")).find(Boolean)!);
export const eye = (title: string) => rowOf(title).getByRole("button", { name: "Preview" });
export const panel = () => screen.queryByRole("complementary", { name: "Document preview" });
export const file = (id: number) => screen.findByText(new RegExp(`^pdf .*/documents/${id}/preview$`));

/** The page with the preview of the first document open. */
export async function openPreview(options?: RenderOptions) {
  const view = setup(options);
  await screen.findByText("Water bill");
  await view.user.click(eye("Water bill"));
  expect(within(panel()!).getByRole("heading", { name: "Water bill" })).toBeInTheDocument();
  return view;
}
