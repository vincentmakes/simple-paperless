import { screen, waitFor, within } from "@testing-library/react";
import { get, post, resetGateway, rowTexts, setup, store } from "@/test/documentsPage";
import { ALL_PERMISSIONS, NESTED_TAGS } from "@/test/fixtures";
import { setViewportWidth } from "@/test/matchMedia";
import type { RenderOptions } from "@/test/render";
import { makePage, makeRow, REFERENCE } from "./testRows";

vi.mock("@/api/client", async (original) => (await import("@/test/apiMock")).mockClient(original));
vi.mock("@/components/filePreview/FilePreview", async () => ({
  default: (await import("@/test/documentsPageStubs")).FilePreviewStub,
}));
vi.mock("ag-grid-react", async () => ({ AgGridReact: (await import("@/test/documentsPageStubs")).GridStub }));

beforeEach(resetGateway);

describe("storage paths", () => {
  const PLACED = [
    makeRow(1, { title: "Statement", storage_path: 11 }),
    makeRow(2, { title: "Lease", storage_path: 14 }),
    makeRow(3, { title: "Keys", storage_path: 13 }),
    makeRow(4, { title: "Loose" }),
    makeRow(5, { title: "Blood test", storage_path: 98 }),
    makeRow(6, { title: "X-ray", storage_path: 99 }),
  ];
  const headers = () => screen.getAllByTestId("group").map((g) => g.textContent);
  beforeEach(() => {
    get.mockResolvedValue(makePage(PLACED));
  });

  it("groups by full name, with the hidden ones together at the end", async () => {
    store({ groupBy: "storage_path", storagePathFolders: false });
    setup();
    await screen.findByText("Statement");
    expect(headers()).toEqual([
      "No storage path1", "Finance/Bank1", "Home1", "Home/Contracts1", "Not visible to you2",
    ]);
  });

  it("groups in folders by itself, also where version 0.2.0 has stored that it does not", async () => {
    store({ groupBy: "storage_path", openSections: ["storagePath"], nestStoragePaths: false });
    setup();
    await screen.findByText("Statement");
    expect(headers()).toEqual([
      "Finance1", "Bank1", "Home2", "Contracts1", "Not visible to you2", "No storage path1",
    ]);
    expect(screen.getByRole("checkbox", { name: "Finance, 8 documents" })).toBeInTheDocument();
  });

  it("turns the folders of the groups and the filter off and on with one switch, and remembers it", async () => {
    store({ groupBy: "storage_path", openSections: ["storagePath"] });
    const { user, unmount } = setup();
    await screen.findByText("Statement");
    expect(headers()).toContain("Contracts1");
    await user.click(screen.getByRole("button", { name: "Group by: Storage path" }));
    const item = await screen.findByRole("menuitemcheckbox", { name: "Show as folders" });
    expect(item).toHaveAccessibleDescription(/Files stay where they are/);
    expect(item).toBeChecked();
    await user.click(item);
    expect(item).not.toBeChecked();
    await waitFor(() => expect(headers()).toContain("Home/Contracts1"));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
    expect(screen.getByRole("checkbox", { name: "Finance/Bank, 3 documents" })).toBeInTheDocument();
    unmount();

    setup();
    await screen.findByText("Statement");
    expect(headers()).toContain("Home/Contracts1");
    await user.click(screen.getByRole("button", { name: "Show as folders" }));
    await waitFor(() => expect(headers()).toContain("Contracts1"));
    expect(screen.getByRole("checkbox", { name: "Finance, 8 documents" })).toBeInTheDocument();
  });

  it("moves the documents in with their folder, also on a phone", async () => {
    setViewportWidth(390);
    store({ groupBy: "storage_path" });
    const { unmount } = setup();
    const start = async (title: string) => {
      const text = await screen.findByText(title);
      return getComputedStyle(text.parentElement!.parentElement!).paddingLeft;
    };
    // Home, Home/Contracts and the documents without one; 16 px is where a row starts.
    expect([await start("Keys"), await start("Lease"), await start("Loose")]).toEqual(["28px", "40px", "28px"]);
    unmount();
    store({ groupBy: "storage_path", storagePathFolders: false });
    setup();
    expect([await start("Keys"), await start("Lease")]).toEqual(["16px", "16px"]);
  });

  it("collapses a folder with everything in it, also at once for all", async () => {
    store({ groupBy: "storage_path" });
    const { user } = setup();
    await user.click(await screen.findByRole("button", { name: "Collapse Home" }));
    await waitFor(() => expect(screen.queryByText("Lease")).not.toBeInTheDocument());
    expect(headers()).toContain("Home2");
    await user.click(screen.getByRole("button", { name: "Collapse all" }));
    await waitFor(() =>
      expect(headers()).toEqual(["Finance1", "Home2", "Not visible to you2", "No storage path1"]),
    );
    await user.click(screen.getByRole("button", { name: "Expand Home" }));
    // What is inside was collapsed as well.
    expect(await screen.findByText("Keys")).toBeInTheDocument();
    expect(screen.queryByText("Lease")).not.toBeInTheDocument();
  });

  it("stores no part of a folder's name when it is collapsed, and still has it closed after a reload", async () => {
    store({ groupBy: "storage_path" });
    const { user, unmount } = setup();
    await user.click(await screen.findByRole("button", { name: "Collapse Home/Contracts" }));
    await waitFor(() => expect(screen.queryByText("Lease")).not.toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Collapse Finance" }));
    await waitFor(() => expect(screen.queryByText("Statement")).not.toBeInTheDocument());
    const stored = localStorage.getItem("simplepaperless.documents")!;
    expect(JSON.parse(stored).collapsed).toEqual({ storage_path: ["f2:14", "f1:11"] });
    expect(stored).not.toMatch(/finance|bank|home|contracts/i);
    unmount();

    setup();
    expect(await screen.findByText("Keys")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Expand Finance" })).toBeInTheDocument();
    expect(screen.queryByText("Lease")).not.toBeInTheDocument();
  });

  it("takes the names an older version has stored out of the browser", async () => {
    store({
      groupBy: "storage_path",
      hiddenColumns: ["added"],
      collapsed: { storage_path: ["/finance", "/home/contracts", "13"], year: ["2024"] },
    });
    setup();
    await screen.findByText("Statement");
    const stored = localStorage.getItem("simplepaperless.documents")!;
    expect(stored).not.toMatch(/finance|contracts/);
    expect(JSON.parse(stored)).toMatchObject({
      groupBy: "storage_path",
      hiddenColumns: ["added"],
      collapsed: { storage_path: ["13"], year: ["2024"] },
    });
  });

  it("writes nothing on a visit when there is nothing to take out", async () => {
    const before = { groupBy: "storage_path", collapsed: { storage_path: ["f1:11"] }, fromNewerVersion: 1 };
    store(before);
    setup();
    await screen.findByText("Keys");
    expect(JSON.parse(localStorage.getItem("simplepaperless.documents")!)).toEqual(before);
  });

  it("has a column that is hidden at first, for old preferences too", async () => {
    const columnOrder = ["title", "correspondent", "document_type", "tags", "created", "added"];
    store({ columnOrder, hiddenColumns: ["added"] });
    const { user } = setup();
    await screen.findByText("Statement");
    expect(screen.getByTestId("headings")).not.toHaveTextContent("Storage path");
    await user.click(screen.getByRole("tab", { name: /^Columns/ }));
    await user.click(await screen.findByRole("checkbox", { name: "Storage path" }));
    await waitFor(() => expect(screen.getByTestId("headings")).toHaveTextContent("Type|Storage path|Tags"));
    expect(rowTexts()[0]).toContain("Finance/Bank");
    expect(rowTexts()[4]).toContain("Not visible to you");
  });

  it("sets it for many documents, or takes it away", async () => {
    get.mockImplementation(async (path) => (path.startsWith("/documents?") ? makePage(PLACED) : PLACED[0]));
    const { user } = setup();
    const choose = async () => {
      await user.click(await screen.findByRole("button", { name: "tick 1" }));
      const bar = within(await screen.findByRole("toolbar", { name: "1 selected" }));
      await user.click(bar.getByRole("button", { name: "Storage path" }));
      return within(await screen.findByRole("dialog", { name: "Set storage path of 1 document" }));
    };
    let dialog = await choose();
    expect(dialog.getByText(/moves the files when the storage path changes/)).toBeInTheDocument();
    await user.click(dialog.getByRole("button", { name: "Remove storage path" }));
    await waitFor(() =>
      expect(post.mock.calls.at(-1)?.[1]).toEqual({ documents: [1], action: "set_storage_path", storage_path: null }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    dialog = await choose();
    await user.click(dialog.getByRole("combobox", { name: "Storage path" }));
    await user.click(await screen.findByRole("option", { name: /Finance\/Taxes/ }));
    await user.click(dialog.getByRole("button", { name: "Apply" }));
    await waitFor(() =>
      expect(post.mock.calls.at(-1)?.[1]).toEqual({ documents: [1], action: "set_storage_path", storage_path: 12 }),
    );
  });

  it("is absent everywhere without the permission", async () => {
    store({ groupBy: "storage_path", hiddenColumns: [] });
    const { user } = setup({
      bootstrap: { permissions: ALL_PERMISSIONS.filter((p) => p !== "view_storagepath") },
    });
    await screen.findByText("Statement");
    expect(screen.queryAllByTestId("group")).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "tick 1" }));
    await user.click(screen.getByRole("tab", { name: /^Columns/ }));
    expect(await screen.findByRole("checkbox", { name: "Correspondent" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Group by" }));
    expect(await screen.findByRole("menuitemradio", { name: "Tags" })).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/storage path|Show as folders/i);
  });
});

describe("nested tags", () => {
  const TAGGED = [
    makeRow(1, { title: "Statement", tags: [2, 20] }),
    makeRow(2, { title: "Assessment", tags: [20, 21, 22] }),
    makeRow(3, { title: "Mortgage", tags: [3, 2, 20] }),
    makeRow(4, { title: "Receipt", tags: [20] }),
    makeRow(5, { title: "Loose" }),
    makeRow(6, { title: "Secret", tags: [77] }),
  ];
  const nested: RenderOptions = { reference: { ...REFERENCE, tags: NESTED_TAGS } };
  /** Headers and titles in the order of the list. */
  const list = () =>
    [...document.querySelectorAll('[data-testid="group"], [data-testid="row"]')].map(
      (node) =>
        (node.getAttribute("data-testid") === "group" ? "# " : "") +
        (TAGGED.find(({ title }) => node.textContent!.includes(title))?.title ?? node.textContent),
    );
  beforeEach(() => {
    get.mockImplementation(
      async (path) => TAGGED.find(({ id }) => path === `/documents/${id}`) ?? makePage(TAGGED),
    );
  });

  it("lists a document only under its deepest tags, once in each branch", async () => {
    store({ groupBy: "tags" });
    setup(nested);
    await screen.findByText("Loose");
    expect(list()).toEqual([
      "# Home1", "Mortgage",
      // Each document of the branch once.
      "# Money4", "Receipt",
      "# Bank2", "Statement", "Mortgage",
      "# Taxes1", "# Tax 20251", "Assessment",
      "# Unknown (#77)1", "Secret",
      "# No tags1", "Loose",
    ]);
  });

  it("turns nesting off and on for the groups and the filter, and remembers it", async () => {
    store({ groupBy: "tags", openSections: ["tags"] });
    const { user, unmount } = setup(nested);
    await screen.findByText("Loose");
    expect(screen.queryByRole("checkbox", { name: /Bank, / })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Group by: Tags" }));
    const item = await screen.findByRole("menuitemcheckbox", { name: "Show nested" });
    expect(item).toBeChecked();
    expect(item).toHaveAccessibleDescription(/only under the deepest tags/);
    await user.click(item);
    await user.keyboard("{Escape}");
    const flat = [
      "# No tags1", "Loose", "# Bank2", "Statement", "Mortgage", "# Home1", "Mortgage",
      "# Money4", "Statement", "Assessment", "Mortgage", "Receipt",
      "# Tax 20251", "Assessment", "# Taxes1", "Assessment", "# Unknown (#77)1", "Secret",
    ];
    await waitFor(() => expect(list()).toEqual(flat));
    expect(await screen.findByRole("checkbox", { name: /^Bank, / })).toBeInTheDocument();
    unmount();
    setup(nested);
    await screen.findByText("Loose");
    expect(list()).toEqual(flat);
    await user.click(screen.getByRole("button", { name: "Show nested" }));
    await waitFor(() => expect(list()[0]).toBe("# Home1"));
  });

  it("is not to be seen while no tag has a parent, or none that this user may see", async () => {
    store({ groupBy: "tags", openSections: ["tags"] });
    const orphans = REFERENCE.tags.map((tag) => (tag.id === 2 ? { ...tag, parent: 99 } : tag));
    const { user } = setup({ reference: { ...REFERENCE, tags: orphans } });
    await screen.findByText("Loose");
    expect(list().filter((line) => line.startsWith("#"))[0]).toBe("# No tags1");
    expect(screen.queryByRole("button", { name: "Show nested" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Group by: Tags" }));
    expect(await screen.findByRole("menuitemcheckbox", { name: "Show as folders" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitemcheckbox", { name: "Show nested" })).not.toBeInTheDocument();
  });

  it("moves the documents in on a phone, as with folders", async () => {
    setViewportWidth(390);
    store({ groupBy: "tags" });
    setup(nested);
    const start = async (title: string) =>
      getComputedStyle((await screen.findByText(title)).parentElement!.parentElement!).paddingLeft;
    expect([await start("Receipt"), await start("Statement"), await start("Assessment"), await start("Loose")]).toEqual([
      "28px", "40px", "52px", "28px",
    ]);
  });

  it("sends whole branches from the bulk dialog", async () => {
    const { user } = setup(nested);
    await user.click(await screen.findByRole("button", { name: "tick 1" }));
    const bar = await screen.findByRole("toolbar", { name: "1 selected" });
    await user.click(within(bar).getByRole("button", { name: "Tags" }));
    const dialog = within(await screen.findByRole("dialog"));
    const pick = async (field: string, name: RegExp) => {
      await user.click(dialog.getByRole("combobox", { name: field }));
      await user.click(await screen.findByRole("option", { name }));
      await user.keyboard("{Escape}");
    };
    await pick("Tags to remove", /Money(?! ›)/);
    // Bank needs Money: the last choice counts, and what is below Taxes still goes.
    await pick("Tags to add", /Bank/);
    await user.click(dialog.getByRole("button", { name: "Apply" }));
    await waitFor(() => expect(post).toHaveBeenCalled());
    expect(post.mock.calls.at(-1)?.[1]).toMatchObject({ add_tags: [20, 2], remove_tags: [22, 21] });
  });
});
