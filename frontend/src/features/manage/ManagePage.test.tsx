import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { api, ApiError } from "@/api/client";
import ReferenceDataProvider from "@/hooks/ReferenceDataProvider";
import { appEvents } from "@/lib/appEvents";
import { ALL_PERMISSIONS, makeCorrespondent, makeStoragePath, makeTag, NESTED_TAGS, READ_ONLY } from "@/test/fixtures";
import { setViewportWidth } from "@/test/matchMedia";
import { renderRoutes, type RenderOptions } from "@/test/render";
import ManagePage from "./ManagePage";
import { nextSort, visibleRows } from "./referenceRows";
import { normalizeColor } from "./tagColor";

vi.mock("@/api/client", async (original) => (await import("@/test/apiMock")).mockClient(original));

const tags = [
  makeTag(1, "Bank", { document_count: 3 }),
  makeTag(2, "Inbox", { document_count: 9, is_inbox_tag: true }),
  makeTag(3, "École", { document_count: 1 }),
  makeTag(4, "Theirs", { document_count: 0, user_can_change: false }),
];
const correspondents = [
  { ...makeCorrespondent(7, "City Power"), last_correspondence: "2026-01-02" },
  makeCorrespondent(8, "Nobody"),
  { ...makeCorrespondent(9, "Zoo"), last_correspondence: "2026-05-02" },
];

const onReference = vi.fn();
let unsubscribe: () => void;
beforeEach(() => {
  vi.resetAllMocks();
  unsubscribe = appEvents.on("referenceDataChanged", onReference);
});
afterEach(() => unsubscribe());

const open = (route = "/manage/tags", options: RenderOptions = {}) =>
  renderRoutes([{ path: "/manage/:tab?", element: <ManagePage /> }], {
    route,
    reference: { tags, correspondents },
    ...options,
  });
const names = () => screen.getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell")[0].textContent);

it("goes to the first tab, and keeps the tab in the address", async () => {
  const { router, user, referenceData } = open("/manage");
  expect(router.state.location.pathname).toBe("/manage/tags");
  expect(referenceData.refresh).toHaveBeenCalledWith("tags");
  await user.click(screen.getByRole("tab", { name: "Document types" }));
  expect(router.state.location.pathname).toBe("/manage/document-types");
  expect(screen.getByText("No document types yet")).toBeVisible();
  expect(referenceData.refresh).toHaveBeenCalledWith("documentTypes");
});

it("shows only the tabs the user may view", () => {
  open("/manage/tags", { bootstrap: { permissions: ["view_correspondent"] } });
  expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Correspondents"]);
});

it("says so when there is nothing to see", () => {
  open("/manage", { bootstrap: { permissions: ["view_document"] } });
  expect(screen.getByText("Nothing to manage")).toBeVisible();
});

it("searches, ignoring case and accents", async () => {
  const { user } = open();
  await user.type(screen.getByLabelText("Search tags"), "ECO");
  expect(names()).toEqual(["École"]);
  await user.type(screen.getByLabelText("Search tags"), "x");
  expect(screen.getByText("No matches for “ECOx”")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Clear search" }));
  expect(names()).toHaveLength(4);
});

it("sorts by the column headers", async () => {
  const { user } = open();
  expect(names()).toEqual(["Bank", "École", "InboxInbox tag", "Theirs"]);
  await user.click(screen.getByRole("button", { name: "Documents" }));
  expect(names()).toEqual(["InboxInbox tag", "Bank", "École", "Theirs"]);
  expect(screen.getByRole("columnheader", { name: "Documents" })).toHaveAttribute("aria-sort", "descending");
  await user.click(screen.getByRole("button", { name: "Documents" }));
  expect(names()[0]).toBe("Theirs");
});

it("puts entries without a date last, whichever way round", () => {
  const sorted = (direction: "asc" | "desc") =>
    visibleRows(correspondents, "", { key: "lastCorrespondence", direction }).map(({ item }) => item.id);
  expect(sorted("asc")).toEqual([7, 9, 8]);
  expect(sorted("desc")).toEqual([9, 7, 8]);
  expect(nextSort({ key: "name", direction: "asc" }, "documents")).toEqual({ key: "documents", direction: "desc" });
});

it.each([
  ["/manage/tags", "Show 3 documents with Bank", "/documents?tags_any=1"],
  ["/manage/correspondents", "Show 2 documents with City Power", "/documents?correspondents=7"],
])("links the count on %s to the list", (route, name, href) => {
  open(route);
  expect(screen.getByRole("link", { name })).toHaveAttribute("href", href);
});

it("creates a tag with a palette colour", async () => {
  vi.mocked(api.post).mockResolvedValue(makeTag(5, "Garden"));
  const { user } = open();
  await user.click(screen.getByRole("button", { name: "New tag" }));
  await user.type(screen.getByLabelText("Name"), "  Garden ");
  await user.click(screen.getByRole("radio", { name: "Colour #3f7d3a" }));
  await user.click(screen.getByRole("checkbox", { name: "Inbox tag" }));
  const chip = within(screen.getByTestId("tag-preview")).getByTitle("Garden");
  expect(chip).toHaveStyle({ backgroundColor: "#3f7d3a", color: "#ffffff" });
  await user.click(screen.getByRole("button", { name: "Create" }));
  expect(api.post).toHaveBeenCalledWith("/tags", { name: "Garden", color: "#3f7d3a", is_inbox_tag: true });
  expect(await screen.findByText("“Garden” created")).toBeVisible();
  expect(onReference).toHaveBeenCalledWith({ kind: "tags" });
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
});

it("checks the name and the colour before sending", async () => {
  const { user } = open();
  await user.click(screen.getByRole("button", { name: "New tag" }));
  fireEvent.change(screen.getByLabelText("Custom colour"), { target: { value: "#12" } });
  await user.click(screen.getByRole("button", { name: "Create" }));
  expect(screen.getByText("Enter a name.")).toBeVisible();
  expect(screen.getByLabelText("Custom colour")).toBeInvalid();
  expect(api.post).not.toHaveBeenCalled();
});

it("reads colours however they are typed", () => {
  expect(normalizeColor("ABC")).toBe("#aabbcc");
  expect(normalizeColor(" #A1b2C3 ")).toBe("#a1b2c3");
  for (const wrong of ["", "#12", "#12345g", "red"]) expect(normalizeColor(wrong)).toBeNull();
});

it("shows a taken name on the field and keeps the dialog", async () => {
  vi.mocked(api.patch).mockRejectedValue(
    new ApiError(400, "validation_error", "x", { name: ["This name is already in use."] }),
  );
  const { user } = open("/manage/correspondents");
  await user.click(screen.getByRole("button", { name: "Edit City Power" }));
  const name = screen.getByLabelText("Name");
  expect(name).toHaveValue("City Power");
  await user.clear(name);
  await user.type(name, "Zoo{Enter}");
  await waitFor(() => expect(name).toHaveAccessibleDescription("This name is already in use."));
  // No colour: that is for tags.
  expect(api.patch).toHaveBeenCalledWith("/correspondents/7", { name: "Zoo" });
  expect(onReference).not.toHaveBeenCalled();
});

it("says how many documents a deletion touches", async () => {
  const onDocuments = vi.fn();
  const stop = appEvents.on("documentsChanged", onDocuments);
  vi.mocked(api.delete).mockResolvedValue(undefined);
  const { user } = open();
  await user.click(screen.getByRole("button", { name: "Delete Bank" }));
  const dialog = screen.getByRole("alertdialog");
  expect(dialog).toHaveTextContent("3 documents lose this tag. The documents themselves are kept.");
  await user.click(within(dialog).getByRole("button", { name: "Delete" }));
  expect(await screen.findByText("“Bank” deleted")).toBeVisible();
  expect(api.delete).toHaveBeenCalledWith("/tags/1");
  expect(onReference).toHaveBeenCalledWith({ kind: "tags" });
  expect(onDocuments).toHaveBeenCalledTimes(1);
  stop();
});

it("offers no change the user may not make", () => {
  open();
  expect(screen.queryByRole("button", { name: "Edit Theirs" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Edit Bank" })).toBeVisible();
});

it.each([
  ["add_tag", "New tag"],
  ["change_tag", "Edit Bank"],
  ["delete_tag", "Delete Bank"],
])("needs %s for “%s”", (permission, button) => {
  open("/manage/tags", { bootstrap: { permissions: ALL_PERMISSIONS.filter((p) => p !== permission) } });
  expect(screen.queryByRole("button", { name: button })).not.toBeInTheDocument();
  expect(screen.getAllByRole("button", { name: /New tag|Edit Bank|Delete Bank/ })).toHaveLength(2);
});

it("invites to create the first entry, if allowed", async () => {
  const { user, unmount } = open("/manage/tags", { reference: {} });
  await user.click(screen.getByRole("button", { name: "New tag" }));
  expect(await screen.findByRole("dialog", { name: "New tag" })).toBeVisible();
  unmount();
  open("/manage/tags", { reference: {}, bootstrap: { permissions: READ_ONLY } });
  expect(screen.getByText("No tags yet")).toBeVisible();
  expect(screen.queryByRole("button", { name: "New tag" })).not.toBeInTheDocument();
});

it("lists rows with a menu on a phone", async () => {
  act(() => setViewportWidth(390));
  const { user } = open("/manage/correspondents");
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: /Reverse order/ }));
  expect(screen.getAllByRole("listitem")[0]).toHaveTextContent("Zoo");
  await user.click(screen.getByRole("button", { name: "Actions for Zoo" }));
  await user.click(await screen.findByRole("menuitem", { name: "Delete" }));
  expect(await screen.findByRole("alertdialog")).toHaveTextContent("Delete “Zoo”?");
});

describe("storage paths", () => {
  const storagePaths = [
    makeStoragePath(11, "Finance/Bank", { path: "finance/{{ title }}", document_count: 37 }),
    makeStoragePath(12, "Home", { document_count: 0, user_can_change: false }),
  ];
  const openPaths = (options: RenderOptions = {}) =>
    open("/manage/storage-paths", { reference: { storagePaths }, ...options });
  const templateField = () => screen.getByRole("textbox", { name: "Path template" });

  it("shows each with its template and leads to its documents", () => {
    openPaths();
    expect(names()).toEqual(["Finance/Bankfinance/{{ title }}", "Home{{ created_year }}/{{ title }}"]);
    expect(screen.getByRole("link", { name: "Show 37 documents with Finance/Bank" })).toHaveAttribute(
      "href",
      "/documents?storage_paths=11",
    );
    expect(screen.queryByRole("button", { name: "Edit Home" })).not.toBeInTheDocument();
  });

  it("creates one, and lists what a template can hold", async () => {
    vi.mocked(api.post).mockResolvedValue(makeStoragePath(20, "Garden"));
    const { user } = openPaths();
    await user.click(screen.getByRole("button", { name: "New storage path" }));
    const dialog = await screen.findByRole("dialog", { name: "New storage path" });
    expect(within(dialog).getAllByRole("listitem").map((li) => li.textContent)).toContain("{{ correspondent }}");
    await user.type(screen.getByLabelText("Name"), "Garden");
    await user.click(screen.getByRole("button", { name: "Create" }));
    expect(screen.getByText("Enter a path template.")).toBeVisible();
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.change(templateField(), { target: { value: " garden/{title} " } });
    await user.click(screen.getByRole("button", { name: "Create" }));
    expect(api.post).toHaveBeenCalledWith("/storage-paths", { name: "Garden", path: "garden/{title}" });
    expect(await screen.findByText("“Garden” created")).toBeVisible();
    expect(onReference).toHaveBeenCalledWith({ kind: "storagePaths" });
  });

  it("shows the server's refusal on the template, in the server's words", async () => {
    vi.mocked(api.patch).mockRejectedValue(
      new ApiError(400, "validation_error", "x", { path: ["Ungültige Vorlage."] }),
    );
    const { user } = openPaths();
    await user.click(screen.getByRole("button", { name: "Edit Finance/Bank" }));
    expect(templateField()).toHaveValue("finance/{{ title }}");
    fireEvent.change(templateField(), { target: { value: "{{ title" } });
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(templateField()).toHaveAccessibleDescription("Ungültige Vorlage."));
    expect(templateField()).toBeInvalid();
    expect(templateField()).toHaveValue("{{ title");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows the template as the server stored it", async () => {
    const stored = makeStoragePath(11, "Finance/Bank", { path: "{{ title }}" });
    const lists: Record<string, unknown[]> = { "/storage-paths": storagePaths };
    vi.mocked(api.get).mockImplementation(async (path) => ({ results: lists[path] ?? [] }));
    vi.mocked(api.patch).mockImplementation(async () => {
      lists["/storage-paths"] = [stored];
      return stored;
    });
    const { user } = renderRoutes(
      [
        {
          path: "/manage/:tab?",
          element: (
            <ReferenceDataProvider>
              <ManagePage />
            </ReferenceDataProvider>
          ),
        },
      ],
      { route: "/manage/storage-paths" },
    );
    await user.click(await screen.findByRole("button", { name: "Edit Finance/Bank" }));
    fireEvent.change(templateField(), { target: { value: "{title}" } });
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(api.patch).toHaveBeenCalledWith("/storage-paths/11", { name: "Finance/Bank", path: "{title}" });
    // The field in the dialog has the same text until the dialog is gone.
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByText("{{ title }}")).toBeVisible();
  });

  it("says what a deletion does to documents and files", async () => {
    vi.mocked(api.delete).mockResolvedValue(undefined);
    const { user } = openPaths();
    await user.click(screen.getByRole("button", { name: "Delete Finance/Bank" }));
    const dialog = screen.getByRole("alertdialog");
    expect(dialog).toHaveTextContent(
      "37 documents will have no storage path. They are kept, and their files move to the default location.",
    );
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("“Finance/Bank” deleted")).toBeVisible();
    expect(api.delete).toHaveBeenCalledWith("/storage-paths/11");
  });

  it("offers only what the permissions allow", () => {
    const { unmount } = openPaths({ bootstrap: { permissions: READ_ONLY } });
    expect(screen.getByText("Finance/Bank")).toBeVisible();
    expect(screen.queryByRole("button", { name: /^(New|Edit|Delete)/ })).not.toBeInTheDocument();
    unmount();
    const { router } = openPaths({
      bootstrap: { permissions: ALL_PERMISSIONS.filter((p) => p !== "view_storagepath") },
    });
    expect(screen.queryByRole("tab", { name: "Storage paths" })).not.toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/manage/tags");
  });
});

describe("nested tags", () => {
  const nested = { reference: { tags: NESTED_TAGS } };
  const onDocuments = vi.fn();
  beforeEach(() => appEvents.on("documentsChanged", onDocuments));
  const dialog = () => within(screen.getByRole("dialog"));
  const edit = async (name: string) => {
    const { user } = open("/manage/tags", nested);
    await user.click(screen.getByRole("button", { name: `Edit ${name}` }));
    return user;
  };
  const pickParent = async (user: Awaited<ReturnType<typeof edit>>, name: RegExp) => {
    await user.click(dialog().getByRole("combobox", { name: "Parent tag" }));
    await user.click(await screen.findByRole("option", { name }));
  };

  it("lists each tag below its parent, sorts among siblings, and finds the way to a match", async () => {
    const { user } = open("/manage/tags", nested);
    const flat = ["Home", "InboxInbox tag", "Money", "Bankin Money", "Taxesin Money", "Tax 2025in Taxes"];
    expect(names()).toEqual(flat);
    await user.click(screen.getByRole("button", { name: "Documents" }));
    expect(names()).toEqual(["Money", "Taxesin Money", "Tax 2025in Taxes", "Bankin Money", "InboxInbox tag", "Home"]);
    await user.type(screen.getByLabelText("Search tags"), "2025");
    expect(names()).toEqual(["Money", "Taxesin Money", "Tax 2025in Taxes"]);
  });

  it("lists them the same way on a phone", () => {
    act(() => setViewportWidth(390));
    open("/manage/tags", nested);
    expect(screen.getAllByRole("listitem").map((row) => row.textContent!.replace(/\d+ documents$/, ""))).toEqual([
      "Home", "InboxInbox tag", "Money", "Bankin Money", "Taxesin Money", "Tax 2025in Taxes",
    ]);
  });

  it("creates a tag inside another", async () => {
    vi.mocked(api.post).mockResolvedValue(makeTag(30, "Card", { parent: 2 }));
    const { user } = open("/manage/tags", nested);
    await user.click(screen.getByRole("button", { name: "New tag" }));
    await user.type(dialog().getByLabelText("Name"), "Card");
    await pickParent(user, /Bank/);
    await user.click(dialog().getByRole("button", { name: "Create" }));
    expect(api.post).toHaveBeenCalledWith("/tags", expect.objectContaining({ name: "Card", parent: 2 }));
    expect(await screen.findByText("“Card” created")).toBeVisible();
    expect(onDocuments).not.toHaveBeenCalled();
  });

  it("says what a parent does to the documents before it is saved, and has them loaded again", async () => {
    vi.mocked(api.patch).mockResolvedValue(makeTag(3, "Home", { parent: 21 }));
    const user = await edit("Home");
    expect(dialog().getByText("A document with this tag gets its parent too.")).toBeVisible();
    await pickParent(user, /Taxes(?! ›)/);
    expect(dialog().getByText("4 documents have this tag and will also get: Money, Taxes")).toBeVisible();
    await user.click(dialog().getByRole("button", { name: "Save" }));
    expect(api.patch).toHaveBeenCalledWith("/tags/3", expect.objectContaining({ parent: 21 }));
    await waitFor(() => expect(onDocuments).toHaveBeenCalledTimes(1));
  });

  it("detaches a tag, and does not mention the parent when it stays", async () => {
    vi.mocked(api.patch).mockResolvedValue(makeTag(2, "Bank"));
    const user = await edit("Bank");
    await pickParent(user, /None/);
    await user.click(dialog().getByRole("button", { name: "Save" }));
    expect(vi.mocked(api.patch).mock.calls[0][1]).toMatchObject({ parent: null });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Edit Bank" }));
    await user.click(dialog().getByRole("button", { name: "Save" }));
    expect(vi.mocked(api.patch).mock.calls[1][1]).not.toHaveProperty("parent");
    expect(onDocuments).not.toHaveBeenCalled();
  });

  it("shows the server's refusal of a parent at the field", async () => {
    const message = "Maximum nesting depth exceeded.";
    vi.mocked(api.patch).mockRejectedValue(new ApiError(400, "validation_error", "x", { parent: [message] }));
    const user = await edit("Home");
    await pickParent(user, /Bank/);
    await user.click(dialog().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(dialog().getByRole("combobox", { name: "Parent tag" })).toBeInvalid());
    expect(dialog().getByText(message)).toBeVisible();
    expect(dialog().getByRole("combobox", { name: "Parent tag" })).toHaveAccessibleDescription(message);
  });

  it("warns that the tags below are deleted too", async () => {
    vi.mocked(api.delete).mockResolvedValue(undefined);
    const { user } = open("/manage/tags", nested);
    await user.click(screen.getByRole("button", { name: "Delete Money" }));
    const warning = await screen.findByRole("alertdialog");
    expect(warning).toHaveTextContent("9 documents lose this tag.");
    expect(warning).toHaveTextContent("The 3 tags below it are deleted too: Bank, Taxes, Tax 2025.");
    await user.click(within(warning).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(onDocuments).toHaveBeenCalledTimes(1));
  });

  it("names a few of many, and nothing where there is nothing below", async () => {
    const many = Array.from({ length: 7 }, (_, i) => makeTag(100 + i, `T${i}`, { parent: 3 }));
    const { user } = open("/manage/tags", { reference: { tags: [...NESTED_TAGS, ...many] } });
    await user.click(screen.getByRole("button", { name: "Delete Home" }));
    expect(await screen.findByRole("alertdialog")).toHaveTextContent(
      "The 7 tags below it are deleted too: T0, T1, T2, T3, T4 and 2 more.",
    );
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Delete Bank" }));
    expect(await screen.findByRole("alertdialog")).not.toHaveTextContent("below");
  });
});
