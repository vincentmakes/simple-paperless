import { act, screen, waitFor, within } from "@testing-library/react";
import { ApiError } from "@/api/client";
import { appEvents } from "@/lib/appEvents";
import { eye, file, get, lastListCall, openPreview, panel, resetGateway, ROWS, setup } from "@/test/documentsPage";
import { setViewportWidth } from "@/test/matchMedia";
import { makePage } from "./testRows";

// What an edit in the panel does to the list is in DocumentsPage.previewEdits.test.tsx.

vi.mock("@/api/client", async (original) => (await import("@/test/apiMock")).mockClient(original));
vi.mock("@/components/filePreview/FilePreview", async () => ({
  default: (await import("@/test/documentsPageStubs")).FilePreviewStub,
}));
vi.mock("ag-grid-react", async () => ({ AgGridReact: (await import("@/test/documentsPageStubs")).GridStub }));

beforeEach(resetGateway);

describe("the preview", () => {
  it("opens and closes with the eye, and leaves the list where it is", async () => {
    const { user, router } = await openPreview();
    await file(1);
    expect(eye("Water bill")).toHaveAttribute("aria-pressed", "true");
    expect(eye("Tax letter")).toHaveAttribute("aria-pressed", "false");
    expect(router.state.location.pathname).toBe("/documents");
    await user.click(eye("Water bill"));
    await waitFor(() => expect(panel()).not.toBeInTheDocument());
  });

  it("follows a click and the arrow keys while it is open", async () => {
    const { user, router } = await openPreview();
    await user.click(screen.getByText("Tax letter"));
    expect(within(panel()!).getByRole("heading", { name: "Tax letter" })).toBeInTheDocument();
    await file(2);
    await user.click(screen.getByRole("button", { name: "arrow to 3" }));
    expect(within(panel()!).getByRole("heading", { name: "Old scan" })).toBeInTheDocument();
    await file(3);
    expect(router.state.location.pathname).toBe("/documents");
  });

  it("does not open by itself when the arrow keys move", async () => {
    const { user } = setup();
    await screen.findByText("Water bill");
    await user.click(screen.getByRole("button", { name: "arrow to 2" }));
    expect(panel()).not.toBeInTheDocument();
  });

  it.each([
    ["Enter", "enter on 2", "/documents/2"],
    ["its button", "Open", "/documents/1"],
  ])("opens the document with %s", async (_how, name, path) => {
    const { user, router } = await openPreview();
    await user.click(screen.getByRole("button", { name }));
    expect(router.state.location.pathname).toBe(path);
  });

  it("opens the document with a double click, and stays on it", async () => {
    const { user, router } = await openPreview();
    await user.dblClick(screen.getByText("Tax letter"));
    expect(router.state.location.pathname).toBe("/documents/2");
    await act(() => router.navigate("/documents"));
    expect(within(panel()!).getByRole("heading", { name: "Tax letter" })).toBeInTheDocument();
  });

  it("closes on Escape, but not while a document covers the list", async () => {
    const { user, router } = await openPreview();
    const shown = await file(1);
    await user.click(screen.getByRole("button", { name: "Open" }));
    await user.keyboard("{Escape}");
    // Out of reach, but kept: its page and zoom are still there afterwards.
    expect(panel()).not.toBeInTheDocument();
    expect(shown.closest("[inert]")).not.toBeNull();
    await act(() => router.navigate("/documents"));
    expect(panel()).toBeInTheDocument();
    expect(shown).toBeInTheDocument();
    expect(shown.closest("[inert]")).toBeNull();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(panel()).not.toBeInTheDocument());
  });

  it("closes when its document is deleted", async () => {
    await openPreview();
    act(() => appEvents.emit("documentsChanged", { ids: [1], deleted: true }));
    await waitFor(() => expect(panel()).not.toBeInTheDocument());
    expect(screen.getByText("Tax letter")).toBeInTheDocument();
  });

  it("closes when its document turns out to be gone", async () => {
    let answer!: (err: Error) => void;
    const gone = new Promise<never>((_, reject) => (answer = reject));
    get.mockImplementation((path) =>
      path.startsWith("/documents?") ? Promise.resolve(makePage(ROWS)) : gone,
    );
    await openPreview();
    await waitFor(() => expect(get).toHaveBeenCalledWith("/documents/1"));
    await act(async () => answer(new ApiError(404, "not_found", "Gone")));
    await waitFor(() => expect(panel()).not.toBeInTheDocument());
    expect(screen.queryByText("Water bill")).not.toBeInTheDocument();
    expect(screen.getByText("Tax letter")).toBeInTheDocument();
  });

  it("remembers whether its details are folded", async () => {
    const { user, unmount } = await openPreview();
    await user.click(screen.getByRole("button", { name: "Hide details" }));
    expect(screen.getByRole("button", { name: "Show details" })).toHaveAttribute("aria-expanded", "false");
    unmount();
    await openPreview();
    expect(screen.getByRole("button", { name: "Show details" })).toBeInTheDocument();
  });

  it.each([
    [1280, "Hide details"],
    [800, "Show details"],
  ])("starts at %i px with a button to %s", async (width, name) => {
    setViewportWidth(width);
    await openPreview();
    expect(screen.getByRole("button", { name })).toBeInTheDocument();
  });

  it("closes when a filter takes its document away, but only once the answer is there", async () => {
    const { user } = await openPreview();
    let answer!: (page: ReturnType<typeof makePage>) => void;
    // The document itself is read as before.
    get.mockImplementation((path) =>
      path.startsWith("/documents?")
        ? new Promise((resolve) => (answer = resolve as typeof answer))
        : Promise.resolve(ROWS[0]),
    );
    await user.click(screen.getByRole("checkbox", { name: /^Bank/ }));
    await waitFor(() => expect(lastListCall()).toContain("tags_any=2"));
    expect(panel()).toBeInTheDocument();
    await act(async () => answer(makePage([ROWS[1]])));
    await waitFor(() => expect(panel()).not.toBeInTheDocument());
    expect(screen.getByText("Tax letter")).toBeInTheDocument();
  });

  it("shows an archived picture as the PDF it is", async () => {
    const scan = { mime_type: "image/jpeg", original_file_name: "1.jpg" };
    const row = { ...ROWS[0], ...scan, archived_file_name: "1.pdf" };
    get.mockImplementation(async (path) => (path.startsWith("/documents?") ? makePage([row]) : row));
    await openPreview();
    await file(1);
  });

  it("marks a document in every group it is in", async () => {
    localStorage.setItem("simplepaperless.documents", JSON.stringify({ groupBy: "tags" }));
    const { user } = setup();
    const eyes = () => screen.getAllByRole("button", { name: "Preview", pressed: true });
    await screen.findAllByText("Water bill");
    await user.click(eye("Water bill"));
    await waitFor(() => expect(eyes()).toHaveLength(2));
  });

  it("keeps the selection and its bar apart", async () => {
    const { user } = await openPreview();
    await user.click(screen.getByRole("button", { name: "tick 2" }));
    expect(await screen.findByRole("toolbar", { name: "1 selected" })).toBeInTheDocument();
    expect(within(panel()!).getByRole("heading", { name: "Water bill" })).toBeInTheDocument();
  });
});
