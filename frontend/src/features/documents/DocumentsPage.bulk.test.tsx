import { screen, waitFor, within } from "@testing-library/react";
import { ApiError } from "@/api/client";
import { get, post, resetGateway, ROWS, setup } from "@/test/documentsPage";
import { READ_ONLY } from "@/test/fixtures";
import type { RenderOptions } from "@/test/render";
import { makePage } from "./testRows";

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
