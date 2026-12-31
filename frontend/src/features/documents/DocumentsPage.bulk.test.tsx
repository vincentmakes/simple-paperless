import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { ApiError } from "@/api/client";
import { appEvents } from "@/lib/appEvents";
import { get, openPreview, post, resetGateway, ROWS, setup } from "@/test/documentsPage";
import { ALL_PERMISSIONS, makeTag, READ_ONLY } from "@/test/fixtures";
import { setViewportWidth } from "@/test/matchMedia";
import type { RenderOptions } from "@/test/render";
import { makePage, REFERENCE } from "./testRows";

vi.mock("@/api/client", async (original) => (await import("@/test/apiMock")).mockClient(original));
vi.mock("@/components/filePreview/FilePreview", async () => ({
  default: (await import("@/test/documentsPageStubs")).FilePreviewStub,
}));
vi.mock("ag-grid-react", async () => ({ AgGridReact: (await import("@/test/documentsPageStubs")).GridStub }));

beforeEach(resetGateway);

describe("bulk actions", () => {
  async function select(options?: RenderOptions) {
    const view = setup(options);
    await view.user.click(await screen.findByRole("button", { name: "tick 1" }));
    await view.user.click(screen.getByRole("button", { name: "tick 2" }));
    const bar = await screen.findByRole("toolbar", { name: "2 selected" });
    return { ...view, bar: within(bar) };
  }
  const sent = () => post.mock.calls.at(-1);

  it("adds and removes tags", async () => {
    const { user, bar } = await select();
    await user.click(bar.getByRole("button", { name: "Tags" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Change tags of 2 documents" }));
    expect(dialog.getByRole("button", { name: "Apply" })).toBeDisabled();
    await user.click(dialog.getByRole("combobox", { name: "Tags to add" }));
    await user.click(await screen.findByRole("option", { name: /Bank/ }));
    await user.keyboard("{Escape}");
    await user.click(dialog.getByRole("combobox", { name: "Tags to remove" }));
    await user.click(await screen.findByRole("option", { name: /Inbox/ }));
    await user.click(dialog.getByRole("button", { name: "Apply" }));
    expect(await screen.findByText("2 documents updated")).toBeInTheDocument();
    expect(sent()).toEqual([
      "/documents/bulk-edit",
      { documents: [1, 2], action: "modify_tags", add_tags: [2], remove_tags: [1] },
    ]);
    // Done: nothing is selected any more.
    await waitFor(() => expect(screen.queryByRole("toolbar")).not.toBeInTheDocument());
  });

  describe("Out of inbox", () => {
    const NAME = "Out of inbox: remove the inbox tags";
    const [INBOX, BANK, SCANNED] = [1, 2, 30];
    const inboxAction = (documents: number[]) => [
      "/documents/bulk-edit",
      { documents, action: "modify_tags", add_tags: [], remove_tags: [INBOX] },
    ];

    it("takes the inbox tags off at once, without a question, and only where there are any", async () => {
      expect(ROWS[1].tags).toEqual([BANK]);
      const { user, bar } = await select();
      const button = bar.getByRole("button", { name: NAME });
      expect(button).toHaveTextContent("Out of inbox");
      expect(button).toHaveClass("MuiButton-colorSuccess");
      expect(button.querySelector('[data-icon="outbox"]')).toBeInTheDocument();
      expect(button.querySelector('[data-icon="check"]')).not.toBeInTheDocument();
      await user.click(button);
      expect(await screen.findByText("1 document is now out of the inbox")).toBeInTheDocument();
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(post.mock.calls).toEqual([inboxAction([1])]);
      // The other one was not touched, and stays selected.
      expect(await screen.findByRole("toolbar", { name: "1 selected" })).toBeInTheDocument();
    });

    it("keeps messages above the bar while it is there, and not once a document covers it", async () => {
      const room = () => document.documentElement.style.getPropertyValue("--sp-room-below-messages");
      const { user, router } = await select();
      expect(room()).not.toBe("");
      await act(() => router.navigate("/documents/1"));
      expect(room()).toBe("");
      await act(() => router.navigate("/documents"));
      expect(room()).not.toBe("");
      await user.click(screen.getByRole("button", { name: "Clear selection" }));
      await waitFor(() => expect(room()).toBe(""));
    });

    it("ends the selection when all of it was in the inbox", async () => {
      get.mockResolvedValue(makePage([ROWS[0], { ...ROWS[1], tags: [INBOX, BANK] }]));
      const { user, bar } = await select();
      await user.click(bar.getByRole("button", { name: NAME }));
      expect(await screen.findByText("2 documents are now out of the inbox")).toBeInTheDocument();
      expect(post.mock.calls).toEqual([inboxAction([1, 2])]);
      await waitFor(() => expect(screen.queryByRole("toolbar")).not.toBeInTheDocument());
    });

    it("says which tags below the inbox tag go along", async () => {
      // The second is not in the inbox: what is on it stays.
      get.mockResolvedValue(makePage([{ ...ROWS[0], tags: [INBOX, SCANNED] }, ROWS[1]]));
      const tags = [...REFERENCE.tags, makeTag(SCANNED, "Scanned", { parent: INBOX })];
      const { user, bar } = await select({ reference: { ...REFERENCE, tags } });
      await user.click(bar.getByRole("button", { name: NAME }));
      expect(
        await screen.findByText("1 document is now out of the inbox. Also removed: Scanned"),
      ).toBeInTheDocument();
      expect(sent()?.[1]).toMatchObject({ remove_tags: [INBOX] });
    });

    it("follows a queued change to its end, and shows that it is running", async () => {
      const task = (status: string) => ({ task_id: "t", status, message: null });
      let status = "started";
      const list = get.getMockImplementation()!;
      get.mockImplementation(async (path, options) =>
        path === "/tasks/t" ? task(status) : list(path, options),
      );
      post.mockResolvedValue({ task_id: "t" });
      const changed = vi.fn();
      const stop = appEvents.on("documentsChanged", changed);
      const { bar } = await select();
      const button = bar.getByRole("button", { name: NAME });
      vi.useFakeTimers();
      try {
        fireEvent.click(button);
        await act(() => vi.advanceTimersByTimeAsync(2_500));
        expect(get).toHaveBeenCalledWith("/tasks/t", expect.anything());
        expect(button).toHaveAttribute("aria-busy", "true");
        expect(within(button).getByRole("progressbar")).toBeInTheDocument();
        expect(bar.getByRole("button", { name: "Delete" })).toBeDisabled();
        expect(within(bar.getByRole("button", { name: "Delete" })).queryByRole("progressbar")).toBeNull();
        expect(changed).not.toHaveBeenCalled();
        expect(screen.queryByText(/out of the inbox/)).not.toBeInTheDocument();
        status = "success";
        await act(() => vi.advanceTimersByTimeAsync(1_000));
        expect(changed.mock.calls).toEqual([[{ ids: [1] }]]);
        expect(screen.getByText("1 document is now out of the inbox")).toBeInTheDocument();
        expect(screen.getByRole("toolbar", { name: "1 selected" })).toBeInTheDocument();
      } finally {
        vi.useRealTimers();
        stop();
      }
    });

    it("does not show as running while another action is", async () => {
      post.mockReturnValue(new Promise(() => {}));
      const { user, bar } = await select();
      await user.click(bar.getByRole("button", { name: "Type" }));
      await user.click(await screen.findByRole("button", { name: "Remove type" }));
      const button = screen.getByRole("button", { name: NAME, hidden: true });
      expect(button).toBeDisabled();
      expect(within(button).queryByRole("progressbar", { hidden: true })).toBeNull();
    });

    it("needs more room beside the preview, but only while it is there", async () => {
      // The panel covers 624 px of it, which leaves 480: between the two numbers in `barWidths.ts`.
      vi.stubGlobal("innerWidth", 1104);
      const { user } = await openPreview();
      const end = (name: string) => getComputedStyle(screen.getByRole("toolbar", { name }).parentElement!).right;
      await user.click(screen.getByRole("button", { name: "tick 2" }));
      expect(end("1 selected")).toBe("624px");
      await user.click(screen.getByRole("button", { name: "tick 1" }));
      expect(end("2 selected")).toBe("0px");
      vi.unstubAllGlobals();
    });

    it("runs once, and leaves what was selected meanwhile", async () => {
      let answer!: () => void;
      post.mockReturnValue(new Promise((resolve) => (answer = () => resolve({ task_id: null } as never))));
      const { user } = setup();
      await user.click(await screen.findByRole("button", { name: "tick 1" }));
      const bar = within(await screen.findByRole("toolbar", { name: "1 selected" }));
      await user.click(bar.getByRole("button", { name: NAME }));
      expect(bar.getByRole("button", { name: NAME })).toBeDisabled();
      expect(bar.getByRole("button", { name: "Delete" })).toBeDisabled();
      await user.click(screen.getByRole("button", { name: "tick 2" }));
      await act(async () => answer());
      expect(await screen.findByText("1 document is now out of the inbox")).toBeInTheDocument();
      expect(await screen.findByRole("toolbar", { name: "1 selected" })).toBeInTheDocument();
    });

    it("keeps the selection when it fails", async () => {
      post.mockRejectedValue(new ApiError(403, "permission_denied", "x"));
      const { user, bar } = await select();
      await user.click(bar.getByRole("button", { name: NAME }));
      expect(await screen.findByRole("alert")).toHaveTextContent("do not have permission");
      expect(bar.getByRole("button", { name: NAME })).toBeEnabled();
    });

    it("is not offered when nothing that is selected is in the inbox", async () => {
      expect(ROWS[1].tags).toEqual([BANK]);
      const { user } = setup();
      await user.click(await screen.findByRole("button", { name: "tick 2" }));
      const bar = within(await screen.findByRole("toolbar", { name: "1 selected" }));
      expect(bar.queryByRole("button", { name: NAME })).not.toBeInTheDocument();
    });

    it.each(["view_tag", "change_document"] as const)("is not offered without %s", async (missing) => {
      const { bar } = await select({
        bootstrap: { permissions: ALL_PERMISSIONS.filter((p) => p !== missing) },
      });
      expect(bar.queryByRole("button", { name: NAME })).not.toBeInTheDocument();
    });

    it("is in the bar of a phone", async () => {
      act(() => setViewportWidth(390));
      const { user } = setup();
      await user.click(await screen.findByRole("button", { name: "View options" }));
      await user.click(await screen.findByRole("button", { name: /^Select/ }));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      await user.click(await screen.findByText("Water bill"));
      const bar = within(await screen.findByRole("toolbar", { name: "1 selected" }));
      const button = bar.getByRole("button", { name: NAME });
      expect(button).toHaveTextContent("Out of inbox");
      expect(button.querySelector('[data-icon="outbox"]')).toBeInTheDocument();
      expect(button.querySelector('[data-icon="check"]')).not.toBeInTheDocument();
      await user.click(button);
      expect(await screen.findByText("1 document is now out of the inbox")).toBeInTheDocument();
      await waitFor(() => expect(screen.queryByRole("toolbar")).not.toBeInTheDocument());
    });
  });

  it("sets a correspondent", async () => {
    const { user, bar } = await select();
    await user.click(bar.getByRole("button", { name: "Correspondent" }));
    const dialog = within(await screen.findByRole("dialog"));
    await user.click(dialog.getByRole("combobox"));
    await user.click(await screen.findByRole("option", { name: /Zenith/ }));
    await user.click(dialog.getByRole("button", { name: "Apply" }));
    await screen.findByText("2 documents updated");
    expect(sent()?.[1]).toEqual({ documents: [1, 2], action: "set_correspondent", correspondent: 3 });
  });

  it("takes the document type away, and names it so", async () => {
    const { user, bar } = await select();
    await user.click(bar.getByRole("button", { name: "Type" }));
    await user.click(await screen.findByRole("button", { name: "Remove type" }));
    await screen.findByText("2 documents updated");
    expect(sent()?.[1]).toEqual({ documents: [1, 2], action: "set_document_type", document_type: null });
  });

  it("asks before it deletes", async () => {
    const { user, bar } = await select();
    await user.click(bar.getByRole("button", { name: "Delete" }));
    const dialog = within(await screen.findByRole("alertdialog", { name: "Delete 2 documents?" }));
    expect(dialog.getByText(/trash of Paperless-ngx/)).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
    get.mockResolvedValue(makePage([ROWS[2]]));
    await user.click(dialog.getByRole("button", { name: /delete|confirm/i }));
    await screen.findByText("2 documents moved to the trash");
    expect(sent()?.[1]).toEqual({ documents: [1, 2], action: "delete" });
    await waitFor(() => expect(screen.queryByText("Water bill")).not.toBeInTheDocument());
  });

  it("keeps the selection when it fails", async () => {
    post.mockRejectedValue(new ApiError(403, "permission_denied", "x"));
    const { user, bar } = await select();
    await user.click(bar.getByRole("button", { name: "Type" }));
    await user.click(await screen.findByRole("button", { name: "Remove type" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("do not have permission");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(await screen.findByRole("toolbar", { name: "2 selected" })).toBeInTheDocument();
  });

  it("offers no tick for a document the user may not change", async () => {
    await select();
    expect(screen.queryByRole("button", { name: "tick 3" })).not.toBeInTheDocument();
  });

  it("offers only what the user may do", async () => {
    const permissions = [...READ_ONLY, "delete_document" as const];
    const { bar } = await select({ bootstrap: { permissions } });
    expect(bar.getByRole("button", { name: "Delete" })).toBeInTheDocument();
    expect(bar.queryByRole("button", { name: "Tags" })).not.toBeInTheDocument();
  });

  it("has no selection at all for someone who can only look", async () => {
    localStorage.setItem("simplepaperless.documents", JSON.stringify({ groupBy: "tags" }));
    setup({ bootstrap: { permissions: READ_ONLY } });
    await screen.findByText("Tax letter");
    expect(screen.queryByRole("button", { name: /^tick/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: /Select all/ })).not.toBeInTheDocument();
  });
});
