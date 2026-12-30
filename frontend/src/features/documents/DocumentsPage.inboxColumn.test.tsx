import { act, screen, waitFor, within } from "@testing-library/react";
import { api, ApiError } from "@/api/client";
import { get, panel, resetGateway, setup } from "@/test/documentsPage";
import { grid } from "@/test/documentsPageStubs";
import { ALL_PERMISSIONS } from "@/test/fixtures";
import { setViewportWidth } from "@/test/matchMedia";
import type { DocumentRow } from "@/types";
import { INBOX_COLUMN } from "./inbox";
import { makePage, makeRow } from "./testRows";

vi.mock("@/api/client", async (original) => (await import("@/test/apiMock")).mockClient(original));
vi.mock("@/components/filePreview/FilePreview", async () => ({
  default: (await import("@/test/documentsPageStubs")).FilePreviewStub,
}));
vi.mock("ag-grid-react", async () => ({ AgGridReact: (await import("@/test/documentsPageStubs")).GridStub }));

const [INBOX, HOME] = [1, 3];
const NAME = "Remove from inbox";
const buttons = () => screen.queryAllByRole("button", { name: NAME });
const hasColumn = () => grid.columns.some(({ colId }) => colId === INBOX_COLUMN);
const rowOf = (title: string) => within(screen.getByText(title).closest<HTMLElement>("[data-testid=row]")!);

beforeEach(() => {
  resetGateway();
  const stored = new Map<number, DocumentRow>(
    [
      makeRow(1, { title: "Water bill", tags: [INBOX, HOME] }),
      makeRow(2, { title: "Tax letter", tags: [INBOX] }),
      makeRow(3, { title: "Old scan", tags: [INBOX], user_can_change: false }),
      makeRow(4, { title: "Rent", tags: [HOME] }),
    ].map((row) => [row.id, row]),
  );
  get.mockImplementation(async (path) => {
    if (!path.startsWith("/documents?")) return stored.get(Number(path.split("/").at(-1)));
    return makePage([...stored.values()].filter(({ tags }) => !path.includes("inbox=true") || tags.includes(INBOX)));
  });
  vi.mocked(api.patch)
    .mockReset()
    .mockImplementation(async (path) => {
      const id = Number(path.split("/").at(-1));
      stored.set(id, { ...stored.get(id)!, tags: stored.get(id)!.tags.filter((tag) => tag !== INBOX) });
      return stored.get(id) as never;
    });
});

it("comes and goes with the filter on the inbox", async () => {
  const { user } = setup();
  await screen.findByText("Water bill");
  expect(hasColumn()).toBe(false);
  expect(buttons()).toHaveLength(0);
  // The switch of the section.
  const inboxOnly = screen.getByLabelText(/^Only documents in the inbox/);
  await user.click(inboxOnly);
  await waitFor(() => expect(hasColumn()).toBe(true));
  await user.click(inboxOnly);
  await waitFor(() => expect(hasColumn()).toBe(false));
  // An inbox tag is the same filter, as a saved view has it.
  await user.click(screen.getByRole("checkbox", { name: /^Inbox/ }));
  await waitFor(() => expect(hasColumn()).toBe(true));
});

it("has a button only for what is in the inbox and may be changed", async () => {
  setup({ route: "/documents?tags_any=1,3" });
  await screen.findByText("Rent");
  expect(buttons()).toHaveLength(2);
  expect(rowOf("Water bill").getByRole("button", { name: NAME })).toBeInTheDocument();
  expect(rowOf("Old scan").queryByRole("button", { name: NAME })).not.toBeInTheDocument();
  expect(rowOf("Rent").queryByRole("button", { name: NAME })).not.toBeInTheDocument();
});

it.each(["change_document", "view_tag"])("is missing without %s", async (permission) => {
  const permissions = ALL_PERMISSIONS.filter((p) => p !== permission);
  setup({ route: "/documents?inbox=true", bootstrap: { permissions } });
  await screen.findByText("Water bill");
  expect(hasColumn()).toBe(false);
});

it("is not one of the columns to choose from, and not on a phone", async () => {
  const { user, unmount } = setup({ route: "/documents?inbox=true" });
  await screen.findByText("Water bill");
  await user.click(screen.getByRole("tab", { name: "Columns" }));
  const group = screen.getByRole("group", { name: "Columns" });
  expect(within(group).getByRole("checkbox", { name: "Tags" })).toBeInTheDocument();
  expect(within(group).queryByRole("checkbox", { name: NAME })).not.toBeInTheDocument();
  unmount();

  setViewportWidth(390);
  setup({ route: "/documents?inbox=true" });
  await screen.findByText("Water bill");
  expect(hasColumn()).toBe(false);
  expect(buttons()).toHaveLength(0);
});

it("takes the document out of the list, without opening it, and closes its preview", async () => {
  const { user, router } = setup({ route: "/documents?inbox=true" });
  await screen.findByText("Water bill");
  await user.click(rowOf("Water bill").getByRole("button", { name: "Preview" }));
  expect(panel()).toBeInTheDocument();
  const [row] = screen.getAllByTestId("row");
  await user.click(within(row).getByRole("button", { name: NAME }));
  expect(await screen.findByText("Removed from the inbox")).toBeInTheDocument();
  await waitFor(() => expect(screen.getAllByTestId("row")).toHaveLength(2));
  expect(api.patch).toHaveBeenCalledExactlyOnceWith("/documents/1", { remove_inbox_tags: true });
  await waitFor(() => expect(panel()).not.toBeInTheDocument());
  expect(router.state.location.pathname).toBe("/documents");
});

it("keeps the message and Undo when the preview reads the document before the list does", async () => {
  // Only the list can give its requests up, so only they have a signal.
  const answer = get.getMockImplementation()!;
  let listAsked = false;
  let answerList!: () => void;
  const held = new Promise<void>((resolve) => (answerList = resolve));
  let previewRead = false;
  get.mockImplementation(async (path, options) => {
    const document = await answer(path, options);
    if (path !== "/documents/1") return document;
    if (options?.signal) {
      listAsked = true;
      await held;
    } else previewRead ||= listAsked;
    return document;
  });
  setup({ route: "/documents?inbox=true" });
  await screen.findByText("Water bill");
  const row = rowOf("Water bill");
  const [eye, remove] = ["Preview", NAME].map((name) => row.getByRole("button", { name }));
  // Without the pauses of a user: the row is changed before the panel has settled on its document.
  act(() => eye.click());
  await act(async () => remove.click());
  expect(await screen.findByText("Removed from the inbox")).toBeInTheDocument();
  await waitFor(() => expect(previewRead).toBe(true));
  await act(async () => answerList());
  await waitFor(() => expect(screen.getAllByTestId("row")).toHaveLength(2));
  expect(screen.getByText("Removed from the inbox")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Undo" })).toBeInTheDocument();
  await waitFor(() => expect(panel()).not.toBeInTheDocument());
});

it("takes the button off a row that stays in the list for another tag", async () => {
  const { user } = setup({ route: "/documents?tags_any=1,3" });
  await screen.findByText("Water bill");
  await user.click(rowOf("Water bill").getByRole("button", { name: NAME }));
  await waitFor(() => expect(rowOf("Water bill").queryByRole("button", { name: NAME })).not.toBeInTheDocument());
  expect(buttons()).toHaveLength(1);
});

it("keeps the row and its button when the change is refused", async () => {
  vi.mocked(api.patch).mockRejectedValueOnce(new ApiError(403, "permission_denied", "No"));
  const { user } = setup({ route: "/documents?inbox=true" });
  await screen.findByText("Water bill");
  await user.click(rowOf("Water bill").getByRole("button", { name: NAME }));
  expect(await screen.findByText(/^“Water bill” was not changed\./)).toBeInTheDocument();
  expect(rowOf("Water bill").getByRole("button", { name: NAME })).toHaveAttribute("aria-busy", "false");
});
