import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { api, ApiError } from "@/api/client";
import { appEvents } from "@/lib/appEvents";
import { ALL_PERMISSIONS, makeCorrespondent, makeTag, READ_ONLY } from "@/test/fixtures";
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
    visibleRows(correspondents, "", { key: "lastCorrespondence", direction }).map((c) => c.id);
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
