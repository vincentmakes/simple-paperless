import { act, screen, waitFor, within } from "@testing-library/react";
import { api, ApiError } from "@/api/client";
import type { FilePreviewProps } from "@/components/filePreview/FilePreview";
import { appEvents } from "@/lib/appEvents";
import { ALL_PERMISSIONS, makeCorrespondent, makeDocumentType, makeStoragePath, makeTag, READ_ONLY } from "@/test/fixtures";
import { returnAfter } from "@/test/returnToApp";
import { setViewportWidth } from "@/test/matchMedia";
import { RotateContext } from "@/features/documents/rotateContext";
import { renderRoutes, type RenderOptions } from "@/test/render";
import type { DocumentDetail } from "@/types";
import DocumentDetailPage from "./DocumentDetailPage";

vi.mock("@/api/client", async (original) => (await import("@/test/apiMock")).mockClient(original));
vi.mock("@/components/filePreview/FilePreview", () => ({
  default: ({ kind, url, rotation }: FilePreviewProps) => (
    <div>
      {`preview ${kind} ${url}`}
      {rotation && <button onClick={() => void rotation.onRotate(90)}>rotate</button>}
    </div>
  ),
}));

const bill: DocumentDetail = {
  id: 41,
  title: "Electricity bill",
  correspondent: 7,
  document_type: 2,
  storage_path: 11,
  tags: [1],
  created: "2026-03-04",
  added: "2026-03-06T09:12:44+00:00",
  modified: "2026-03-06T09:13:02+00:00",
  archive_serial_number: null,
  original_file_name: "scan_0041.pdf",
  page_count: 2,
  mime_type: "application/pdf",
  file_version: null,
  user_can_change: true,
  content: "Dear customer",
  archived_file_name: "bill.pdf",
  owner: 3,
  notes: [{ id: 1, note: "Paid in cash", created: "2026-03-07T10:00:00Z", user: "alex" }],
};

const onChanged = vi.fn();
let unsubscribe: () => void;
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.get).mockResolvedValue(bill);
  unsubscribe = appEvents.on("documentsChanged", onChanged);
});
afterEach(() => unsubscribe());

function open(options: RenderOptions = {}) {
  return renderRoutes(
    [
      { path: "/documents", element: <p>the list</p> },
      { path: "/documents/:id", element: <DocumentDetailPage /> },
    ],
    {
      route: "/documents/41?query=bill",
      reference: {
        tags: [makeTag(1, "Invoice"), makeTag(2, "Paid")],
        correspondents: [makeCorrespondent(7, "City Power")],
        documentTypes: [makeDocumentType(2, "Bill")],
        storagePaths: [makeStoragePath(11, "Finance/Bank"), makeStoragePath(12, "Home")],
      },
      ...options,
    },
  );
}
const titleField = () => screen.findByLabelText("Title");

it("shows the preview, the details, the facts and the notes", async () => {
  open();
  expect(await screen.findByRole("heading", { name: "Electricity bill" })).toBeVisible();
  expect(document.title).toContain("Electricity bill");
  expect(screen.getByText("preview pdf /api/v1/documents/41/preview")).toBeVisible();
  expect(screen.getByLabelText("Correspondent")).toHaveValue("City Power");
  expect(screen.getByText("scan_0041.pdf")).toContainHTML("scan_<wbr>0041.<wbr>pdf");
  expect(screen.getByText("PDF document")).toBeVisible();
  expect(screen.getByText("Paid in cash")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
});

it("links to both files and to Paperless-ngx", async () => {
  const { user } = open();
  expect(await screen.findByRole("link", { name: "Open in Paperless-ngx" })).toHaveAttribute(
    "href",
    "https://paperless.example.com/documents/41/details",
  );
  await user.click(screen.getByRole("button", { name: "Download" }));
  expect(screen.getByRole("menuitem", { name: "Archived PDF" })).toHaveAttribute(
    "href",
    "/api/v1/documents/41/download",
  );
  expect(screen.getByRole("menuitem", { name: "Original file" })).toHaveAttribute(
    "href",
    "/api/v1/documents/41/download?original=true",
  );
});

it("sends only the changed fields and shows the answer", async () => {
  vi.mocked(api.patch).mockResolvedValue({ ...bill, title: "Power bill", modified: "2026-04-01T00:00:00Z" });
  const { user } = open();
  await user.clear(await titleField());
  await user.type(await titleField(), "power bill");
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(api.patch).toHaveBeenCalledWith("/documents/41", { title: "power bill" });
  expect(await screen.findByRole("heading", { name: "Power bill" })).toBeVisible();
  expect(await titleField()).toHaveValue("Power bill");
  expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
  expect(onChanged).toHaveBeenCalledWith({ ids: [41] });
  expect(screen.getByText("Changes saved")).toBeVisible();
});

it("discards edits, and drops the bar when a value is typed back", async () => {
  const { user } = open();
  await user.type(await titleField(), "x");
  await user.click(screen.getByRole("button", { name: "Discard" }));
  expect(await titleField()).toHaveValue("Electricity bill");
  await user.type(await titleField(), "x{Backspace}");
  expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
});

it("puts a refused value on its field", async () => {
  vi.mocked(api.patch).mockRejectedValue(
    new ApiError(400, "validation_error", "no", { archive_serial_number: ["already exists."] }),
  );
  const { user } = open();
  const asn = await screen.findByLabelText("Archive serial number");
  await user.type(asn, "12{Enter}");
  await waitFor(() => expect(asn).toHaveAccessibleDescription("Already exists."));
  expect(asn).toBeInvalid();
  expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
  expect(onChanged).not.toHaveBeenCalled();
});

it("checks the values before it asks the server", async () => {
  const { user } = open();
  await user.clear(await titleField());
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByText("Enter a title.")).toBeVisible();
  expect(api.patch).not.toHaveBeenCalled();
});

it.each([
  ["without the permission", { bootstrap: { permissions: READ_ONLY } }, true],
  ["for a document of someone else", {}, false],
])("is read-only %s", async (_, options, canChange) => {
  vi.mocked(api.get).mockResolvedValue({ ...bill, user_can_change: canChange });
  open(options);
  expect(await screen.findByText("City Power")).toBeVisible();
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Delete document" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Download" })).toBeVisible();
});

it("deletes after a confirmation and goes back to the list", async () => {
  vi.mocked(api.delete).mockResolvedValue(undefined);
  const { user, router } = open();
  // Unsaved edits must not hold back a deleted document.
  await user.type(await titleField(), "x");
  await user.click(screen.getByRole("button", { name: "Delete document" }));
  const dialog = await screen.findByRole("alertdialog");
  expect(dialog).toHaveTextContent("trash in Paperless-ngx");
  expect(api.delete).not.toHaveBeenCalled();
  await user.click(within(dialog).getByRole("button", { name: "Delete" }));
  expect(await screen.findByText("the list")).toBeVisible();
  expect(api.delete).toHaveBeenCalledWith("/documents/41");
  expect(onChanged).toHaveBeenCalledWith({ ids: [41], deleted: true });
  expect(router.state.location.search).toBe("?query=bill");
});

it("stays when deleting fails", async () => {
  vi.mocked(api.delete).mockRejectedValue(new ApiError(403, "permission_denied", "no"));
  const { user } = open();
  await user.click(await screen.findByRole("button", { name: "Delete document" }));
  await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete" }));
  expect(await screen.findByText("You do not have permission to do this.")).toBeVisible();
  expect(onChanged).not.toHaveBeenCalled();
});

it("asks before unsaved changes are lost", async () => {
  const { user, router } = open();
  await user.type(await titleField(), "x");
  const unload = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(unload);
  expect(unload.defaultPrevented).toBe(true);

  await user.click(screen.getByRole("button", { name: "Back to documents" }));
  await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Cancel" }));
  expect(router.state.location.pathname).toBe("/documents/41");
  await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
  expect(await titleField()).toHaveValue("Electricity billx");

  await user.click(screen.getByRole("button", { name: "Back to documents" }));
  await user.click(await screen.findByRole("button", { name: "Discard changes" }));
  expect(await screen.findByText("the list")).toBeVisible();
});

it("leaves at once when nothing changed", async () => {
  const { user } = open();
  await titleField();
  const unload = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(unload);
  expect(unload.defaultPrevented).toBe(false);
  await user.click(screen.getByRole("button", { name: "Back to documents" }));
  expect(await screen.findByText("the list")).toBeVisible();
});

it("shows the text and copies it", async () => {
  const { user } = open();
  await user.click(await screen.findByRole("tab", { name: "Text" }));
  expect(screen.getByText("Dear customer")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Copy text" }));
  expect(await screen.findByText("Text copied")).toBeVisible();
  expect(await navigator.clipboard.readText()).toBe("Dear customer");
});

it("says when there is no text", async () => {
  vi.mocked(api.get).mockResolvedValue({ ...bill, content: " \n" });
  const { user } = open();
  await user.click(await screen.findByRole("tab", { name: "Text" }));
  expect(screen.getByText("No text")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Copy text" })).not.toBeInTheDocument();
});

it("has three tabs on a phone and keeps the edits between them", async () => {
  act(() => setViewportWidth(390));
  const { user } = open();
  expect(await screen.findByRole("tab", { name: "Preview" })).toHaveAttribute("aria-selected", "true");
  expect(screen.queryByLabelText("Title")).not.toBeInTheDocument();
  await user.click(screen.getByRole("tab", { name: "Details" }));
  await user.type(await titleField(), "!");
  await user.click(screen.getByRole("tab", { name: "Text" }));
  expect(screen.getByRole("button", { name: "Save" })).toBeVisible();
  await user.click(screen.getByRole("tab", { name: "Details" }));
  expect(await titleField()).toHaveValue("Electricity bill!");
  await user.click(screen.getByRole("button", { name: "More actions" }));
  expect(screen.getByRole("menuitem", { name: "Download original file" })).toBeVisible();
});

it("is friendly about a document that is not there", async () => {
  vi.mocked(api.get).mockRejectedValue(new ApiError(404, "not_found", "x"));
  const { user } = open();
  expect(await screen.findByText("Document not found")).toBeVisible();
  await user.click(screen.getByText("Back to documents"));
  expect(await screen.findByText("the list")).toBeVisible();
});

it("does not ask the server for an address that is no id", async () => {
  open({ route: "/documents/abc" });
  expect(await screen.findByText("Document not found")).toBeVisible();
  expect(api.get).not.toHaveBeenCalled();
});

it("can try again after an error", async () => {
  vi.mocked(api.get).mockRejectedValueOnce(new ApiError(0, "network_error", "x"));
  const { user } = open();
  await user.click(await screen.findByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("heading", { name: "Electricity bill" })).toBeVisible();
});

describe("the storage path", () => {
  it("is changed like the other details, with a word on what that does", async () => {
    vi.mocked(api.patch).mockResolvedValue({ ...bill, storage_path: 12 });
    const { user } = open();
    const field = await screen.findByRole("combobox", { name: "Storage path" });
    expect(field).toHaveValue("Finance/Bank");
    expect(field).toHaveAccessibleDescription("Paperless-ngx moves the file when this changes.");
    await user.click(field);
    await user.click(await screen.findByRole("option", { name: /Home/ }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(api.patch).toHaveBeenCalledWith("/documents/41", { storage_path: 12 });
  });

  it("is not sent when it is hidden and something else changes", async () => {
    const hidden = { ...bill, storage_path: 99 };
    vi.mocked(api.get).mockResolvedValue(hidden);
    vi.mocked(api.patch).mockResolvedValue({ ...hidden, title: "New" });
    const { user } = open();
    expect(await screen.findByRole("combobox", { name: "Storage path" })).toHaveValue("Not visible to you");
    await user.clear(await titleField());
    await user.type(await titleField(), "New{Enter}");
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith("/documents/41", { title: "New" }));
  });

  it("can be read by those who may not change it", async () => {
    vi.mocked(api.get).mockResolvedValue({ ...bill, storage_path: 99 });
    open({ bootstrap: { permissions: READ_ONLY } });
    expect(await screen.findByText("Not visible to you")).toBeVisible();
  });

  it.each([true, false])("is absent without the permission (may change: %s)", async (canChange) => {
    vi.mocked(api.get).mockResolvedValue({ ...bill, user_can_change: canChange });
    const permissions = ALL_PERMISSIONS.filter((p) => p !== "view_storagepath");
    open({ bootstrap: { permissions } });
    await screen.findByRole("heading", { name: "Electricity bill" });
    expect(screen.queryByLabelText("Storage path")).not.toBeInTheDocument();
    expect(screen.queryByText("Storage path")).not.toBeInTheDocument();
  });
});

describe("Remove from inbox", () => {
  const [INVOICE, PAID, INBOX, SCANNED, URGENT] = [1, 2, 5, 6, 7];
  const reference = {
    tags: [
      makeTag(INBOX, "Inbox", { is_inbox_tag: true }),
      makeTag(INVOICE, "Invoice"),
      makeTag(PAID, "Paid"),
      makeTag(SCANNED, "Scanned", { parent: INBOX }),
      makeTag(URGENT, "Urgent", { is_inbox_tag: true }),
    ],
  };
  const inboxBill = { ...bill, tags: [INVOICE, INBOX] };
  const start = (document: Partial<DocumentDetail> = {}, options: RenderOptions = {}) => {
    vi.mocked(api.get).mockResolvedValue({ ...inboxBill, ...document });
    return open({ reference, ...options });
  };
  const answer = (change: Partial<DocumentDetail>) =>
    vi.mocked(api.patch).mockResolvedValue({ ...inboxBill, ...change, modified: "2026-04-01T00:00:00Z" });
  const done = () => screen.findByRole("button", { name: "Remove from inbox" });

  it("needs no change: it sends the flag alone and goes back to the list", async () => {
    answer({ tags: [INVOICE] });
    const { user, router } = start();
    await user.click(await done());
    expect(await screen.findByText("the list")).toBeVisible();
    expect(vi.mocked(api.patch).mock.calls).toEqual([["/documents/41", { remove_inbox_tags: true }]]);
    expect(onChanged).toHaveBeenCalledWith({ ids: [41] });
    expect(await screen.findByText("Removed from the inbox")).toBeVisible();
    expect(router.state.location.search).toBe("?query=bill");
  });

  it("comes back after Save: an edit is saved first, then the document is done", async () => {
    answer({ title: "Power" });
    const { user, router } = start();
    await user.clear(await titleField());
    await user.type(await titleField(), "Power");
    expect(screen.queryByRole("button", { name: "Remove from inbox" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Changes saved")).toBeVisible();
    expect(router.state.location.pathname).toBe("/documents/41");

    answer({ title: "Power", tags: [INVOICE] });
    await user.click(await done());
    expect(await screen.findByText("the list")).toBeVisible();
    expect(vi.mocked(api.patch).mock.calls).toEqual([
      ["/documents/41", { title: "Power" }],
      ["/documents/41", { remove_inbox_tags: true }],
    ]);
  });

  it("is there again when a value is typed back, and leaves without a question", async () => {
    answer({ tags: [INVOICE] });
    const { user } = start();
    await user.click(await screen.findByRole("combobox", { name: "Tags" }));
    await user.click(await screen.findByRole("option", { name: /Paid/ }));
    expect(screen.getByText("Unsaved changes")).toBeVisible();
    // Off again: the form has touched the tags, but they are the stored ones.
    await user.keyboard("{Backspace}{Escape}");
    await user.click(await done());
    expect(await screen.findByText("the list")).toBeVisible();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("says which tags went along", async () => {
    answer({ tags: [INVOICE] });
    const { user } = start({ tags: [INVOICE, INBOX, SCANNED] });
    await user.click(await done());
    expect(await screen.findByText("Removed from the inbox, and with it: Scanned")).toBeVisible();
  });

  it("stays on a document that is still in the inbox, and does not claim that it left", async () => {
    // Something on the server has put another inbox tag on it.
    answer({ tags: [INVOICE, URGENT] });
    const { user, router } = start();
    await user.click(await done());
    expect(await screen.findByText(/^“Electricity bill” is still in the inbox/)).toBeVisible();
    expect(screen.queryByText(/Removed from the inbox/)).not.toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/documents/41");
    expect(screen.getByText("In the inbox")).toBeVisible();
    expect(await done()).toBeEnabled();
  });

  it("is not offered for an inbox tag that was only added by hand: Save puts it in the inbox", async () => {
    answer({ tags: [INVOICE, INBOX] });
    const { user } = start({ tags: [INVOICE] });
    await user.click(await screen.findByRole("combobox", { name: "Tags" }));
    await user.click(await screen.findByRole("option", { name: /^Inbox(?!.*Scanned)/ }));
    await user.keyboard("{Escape}");
    expect(screen.getByText("Unsaved changes")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Remove from inbox" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Discard" })).toBeVisible();
    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toHaveClass("MuiButton-contained");
    await user.click(save);
    expect(vi.mocked(api.patch).mock.calls).toEqual([["/documents/41", { tags: [INVOICE, INBOX] }]]);
    // Now it is stored, and there is something to be done.
    expect(await done()).toBeVisible();
  });

  it("has a bar for each state", async () => {
    answer({ title: "Electricity billx" });
    const { user } = start();
    const button = await done();
    expect(button).toHaveClass("MuiButton-contained", "MuiButton-colorSuccess");
    expect(button.querySelector('[data-icon="outbox"]')).toBeInTheDocument();
    expect(button.querySelector('[data-icon="check"]')).not.toBeInTheDocument();
    expect(screen.getByText("In the inbox")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Discard" })).not.toBeInTheDocument();

    await user.type(await titleField(), "x");
    expect(screen.getByText("Unsaved changes")).toBeVisible();
    expect(screen.queryByText("In the inbox")).not.toBeInTheDocument();
    // One main action at a time.
    expect(screen.queryByRole("button", { name: "Remove from inbox" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Discard" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Save" })).toHaveClass("MuiButton-contained");

    // Save keeps it in the inbox, and the document open.
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Changes saved")).toBeVisible();
    expect(api.patch).toHaveBeenCalledWith("/documents/41", { title: "Electricity billx" });
    expect(await done()).toBeVisible();
  });

  it("is gone once the inbox tag is taken off by hand: Save does it then", async () => {
    answer({ tags: [INVOICE] });
    const { user } = start();
    await done();
    await user.click(screen.getByRole("combobox", { name: "Tags" }));
    await user.keyboard("{Backspace}{Escape}");
    await user.keyboard("{Backspace}{Escape}");
    expect(screen.queryByRole("button", { name: "Remove from inbox" })).not.toBeInTheDocument();
    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toHaveClass("MuiButton-contained");
    await user.click(save);
    expect(api.patch).toHaveBeenCalledWith("/documents/41", { tags: [] });
  });

  it.each<[string, Partial<DocumentDetail>, RenderOptions]>([
    ["a document that is not in the inbox", { tags: [INVOICE] }, {}],
    ["a document of someone else", { user_can_change: false }, {}],
    ["someone who may only look", {}, { bootstrap: { permissions: READ_ONLY } }],
    [
      "someone who may not see tags",
      {},
      { bootstrap: { permissions: ALL_PERMISSIONS.filter((p) => p !== "view_tag") } },
    ],
  ])("is not offered for %s", async (_, document, options) => {
    start(document, options);
    await screen.findByRole("heading", { name: "Electricity bill" });
    expect(screen.queryByRole("button", { name: "Remove from inbox" })).not.toBeInTheDocument();
    expect(screen.queryByText("In the inbox")).not.toBeInTheDocument();
  });

  it.each([
    ["a refusal", new ApiError(403, "permission_denied", "x"), /not allowed|permission/i],
    ["a lost connection", new ApiError(0, "network_error", "x"), /connection|reach/i],
  ])("keeps the document open after %s", async (_, error, text) => {
    vi.mocked(api.patch).mockRejectedValue(error);
    const { user, router } = start();
    await user.click(await done());
    expect(await screen.findByText(text)).toBeVisible();
    expect(router.state.location.pathname).toBe("/documents/41");
    expect(await done()).toBeEnabled();
    expect(onChanged).not.toHaveBeenCalled();
  });

  describe("with an answer that takes a while", () => {
    let arrive: () => Promise<void>;
    beforeEach(() => {
      vi.mocked(api.patch).mockImplementation(
        () =>
          new Promise((resolve) => {
            arrive = () => act(async () => resolve({ ...inboxBill, tags: [INVOICE] } as never));
          }),
      );
    });

    it("takes nobody away from where they went meanwhile", async () => {
      const { user, router } = start();
      await user.click(await done());
      expect(await done()).toBeDisabled();
      await act(() => router.navigate("/documents/42"));
      await arrive();
      expect(router.state.location.pathname).toBe("/documents/42");
      expect(await screen.findByText("Removed from the inbox")).toBeVisible();
    });

    it("says nothing after the session has ended", async () => {
      const session = new AbortController();
      const { user, router } = start({}, { auth: { sessionSignal: session.signal } });
      await user.click(await done());
      session.abort();
      await arrive();
      expect(router.state.location.pathname).toBe("/documents/41");
      expect(onChanged).not.toHaveBeenCalled();
      expect(screen.queryByText(/Removed from the inbox/)).not.toBeInTheDocument();
    });
  });

  it("is below each tab on a phone", async () => {
    act(() => setViewportWidth(390));
    const { user } = start();
    for (const name of ["Details", "Text", "Preview"]) {
      await user.click(await screen.findByRole("tab", { name }));
      expect(await done()).toBeVisible();
    }
  });
});

describe("Analyse again", () => {
  const [INVOICE, INBOX, AI, SPECIAL] = [1, 5, 8, 9];
  const reference = {
    tags: [
      makeTag(AI, "ai-process", { parent: SPECIAL }),
      makeTag(INBOX, "Inbox", { is_inbox_tag: true }),
      makeTag(INVOICE, "Invoice"),
      makeTag(SPECIAL, "Special"),
    ],
  };
  const start = (document: Partial<DocumentDetail> = {}, options: RenderOptions = {}) => {
    vi.mocked(api.get).mockResolvedValue({ ...bill, ...document });
    return open({ reference, bootstrap: { rescan_tag: "ai-process" }, ...options });
  };
  const NAME = "Analyse again";
  const WAITING = "Waiting for analysis";
  const absent = async () => {
    await screen.findByRole("heading", { name: "Electricity bill" });
    expect(screen.queryByRole("button", { name: NAME })).not.toBeInTheDocument();
  };

  it("sends the stored tags and this one, and leaves the document open", async () => {
    vi.mocked(api.patch).mockResolvedValue({
      ...bill, tags: [INVOICE, SPECIAL, AI], modified: "2026-04-01T00:00:00Z",
    });
    const { user, router } = start();
    await user.click(await screen.findByRole("button", { name: NAME }));
    expect(vi.mocked(api.patch).mock.calls).toEqual([
      ["/documents/41", { tags: [INVOICE, SPECIAL, AI] }],
    ]);
    expect(await screen.findByText("Marked to be analysed again")).toBeVisible();
    expect(screen.getByText(WAITING)).toBeVisible();
    expect(screen.queryByRole("button", { name: NAME })).not.toBeInTheDocument();
    expect(onChanged).toHaveBeenCalledWith({ ids: [41] });
    expect(router.state.location.pathname).toBe("/documents/41");
  });

  it("builds on the tags that the document has by now", async () => {
    vi.mocked(api.patch).mockResolvedValue({ ...bill, tags: [INVOICE, INBOX, SPECIAL, AI] });
    const { user } = start({ tags: [INVOICE] });
    const button = await screen.findByRole("button", { name: NAME });
    vi.mocked(api.get).mockResolvedValue({ ...bill, tags: [INVOICE, INBOX] });
    await user.click(button);
    expect(vi.mocked(api.patch).mock.calls).toEqual([
      ["/documents/41", { tags: [INVOICE, INBOX, SPECIAL, AI] }],
    ]);
  });

  it("sends nothing if the document has the tag by now", async () => {
    const { user } = start();
    const button = await screen.findByRole("button", { name: NAME });
    vi.mocked(api.get).mockResolvedValue({ ...bill, tags: [SPECIAL, AI] });
    await user.click(button);
    expect(await screen.findByText(WAITING)).toBeVisible();
    expect(api.patch).not.toHaveBeenCalled();
    expect(onChanged).toHaveBeenCalledWith({ ids: [41] });
  });

  it.each([
    [502, "paperless_unreachable", []],
    [404, "not_found", [[{ ids: [41], deleted: true }]]],
  ] as const)("gives up when the document cannot be read (%i)", async (status, code, events) => {
    const { user } = start();
    const button = await screen.findByRole("button", { name: NAME });
    vi.mocked(api.get).mockRejectedValue(new ApiError(status, code, "x"));
    await user.click(button);
    expect(await screen.findByText(/^“Electricity bill” was not changed\./)).toBeVisible();
    expect(api.patch).not.toHaveBeenCalled();
    expect(onChanged.mock.calls).toEqual(events);
    expect(await screen.findByRole("button", { name: NAME })).toBeEnabled();
  });

  it("follows the AI tool once the list has heard that the tag is gone", async () => {
    start({ tags: [AI, SPECIAL] });
    expect(await screen.findByText(WAITING)).toBeVisible();
    await elsewhere({ tags: [INVOICE] });
    expect(await screen.findByRole("button", { name: NAME })).toBeVisible();
    expect(screen.queryByText(WAITING)).not.toBeInTheDocument();
  });

  it.each([390, 1280])("is an icon with its name, and gives its focus to what comes in its place (%i px)", async (width) => {
    setViewportWidth(width);
    vi.mocked(api.patch).mockResolvedValue({ ...bill, tags: [INVOICE, INBOX, SPECIAL, AI] });
    const { user } = start({ tags: [INVOICE, INBOX] });
    const button = await screen.findByRole("button", { name: NAME });
    expect(button).not.toHaveTextContent(NAME);
    expect(button.querySelector('[data-icon="wand_stars"]')).toBeInTheDocument();
    expect(screen.getByText("In the inbox")).toBeVisible();
    await user.click(button);
    expect((await screen.findByText(WAITING)).parentElement).toHaveFocus();
  });

  it("stands beside Remove from inbox, not filled, and gives way to unsaved changes", async () => {
    const { user } = start({ tags: [INVOICE, INBOX] });
    expect(await screen.findByRole("button", { name: NAME })).not.toHaveClass("MuiButton-contained");
    expect(screen.getByRole("button", { name: "Remove from inbox" })).toHaveClass("MuiButton-contained");
    await user.type(await titleField(), "x");
    expect(screen.queryByRole("button", { name: NAME })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toBeVisible();
  });

  it("only says so while the document waits", async () => {
    start({ tags: [AI, SPECIAL] });
    expect(await screen.findByText(WAITING)).toBeVisible();
    expect(screen.queryByRole("button", { name: NAME })).not.toBeInTheDocument();
    expect(screen.queryByText("In the inbox")).not.toBeInTheDocument();
  });

  it.each<[string, Partial<DocumentDetail>, RenderOptions]>([
    ["no tag is set", {}, { bootstrap: {} }],
    ["there is no such tag", {}, { bootstrap: { rescan_tag: "other" } }],
    ["the user may only look at the document", { user_can_change: false }, {}],
    ["the user may change nothing", {}, { bootstrap: { rescan_tag: "ai-process", permissions: READ_ONLY } }],
  ])("is not there if %s", async (_, document, options) => {
    start(document, options);
    await absent();
    expect(screen.queryByText(WAITING)).not.toBeInTheDocument();
  });

  it("says why it failed, and stays", async () => {
    vi.mocked(api.patch).mockRejectedValue(new ApiError(502, "paperless_unreachable", "x"));
    const { user } = start();
    await user.click(await screen.findByRole("button", { name: NAME }));
    expect(await screen.findByText("The Paperless-ngx server is not answering.")).toBeVisible();
    expect(screen.getByRole("button", { name: NAME })).toBeEnabled();
  });
});

/** Somebody else changed the document, and the list has heard of it. */
const elsewhere = async (change: Partial<DocumentDetail>, ids = [41]) => {
  vi.mocked(api.get).mockResolvedValue({ ...bill, ...change });
  await act(async () => appEvents.emit("documentsChanged", { ids }));
};
const reads = () => vi.mocked(api.get).mock.calls.length;

describe("a change that was made elsewhere", () => {
  it("shows in a form without unsaved changes", async () => {
    open();
    await titleField();
    // The time of the last change need not move.
    await elsewhere({ title: "Power bill", tags: [2] });
    expect(await screen.findByRole("heading", { name: "Power bill" })).toBeVisible();
    expect(await titleField()).toHaveValue("Power bill");
    expect(screen.getByText("Paid")).toBeVisible();
    expect(screen.queryByText("Unsaved changes")).not.toBeInTheDocument();
    expect(reads()).toBe(2);
  });

  it("does not turn what was typed back into a change", async () => {
    const { user } = open();
    await user.type(await titleField(), "x{Backspace}");
    await elsewhere({ title: "Power bill" });
    expect(await titleField()).toHaveValue("Power bill");
    expect(screen.queryByText("Unsaved changes")).not.toBeInTheDocument();
  });

  it("leaves unsaved changes alone, and shows after Discard", async () => {
    const { user } = open();
    await user.type(await titleField(), " 2");
    await elsewhere({ title: "Power bill", correspondent: null });
    expect(await titleField()).toHaveValue("Electricity bill 2");
    expect(screen.getByLabelText("Correspondent")).toHaveValue("City Power");
    expect(screen.getByRole("heading", { name: "Electricity bill" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Discard" }));
    expect(await titleField()).toHaveValue("Power bill");
    expect(screen.getByLabelText("Correspondent")).toHaveValue("");
  });

  it("is not asked for after a change of this page, or of another document", async () => {
    vi.mocked(api.patch).mockResolvedValue({ ...bill, title: "Power" });
    const { user } = open();
    await user.type(await titleField(), "x");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("heading", { name: "Power" })).toBeVisible();
    await elsewhere({ title: "Other" }, [42]);
    expect(reads()).toBe(1);
  });

  it("is not taken from an answer that is older than the save", async () => {
    const { user } = open();
    await user.type(await titleField(), "x");
    let late!: (document: DocumentDetail) => void;
    vi.mocked(api.get).mockReturnValue(new Promise((resolve) => (late = resolve)) as never);
    act(() => appEvents.emit("documentsChanged", { ids: [41] }));
    vi.mocked(api.patch).mockResolvedValue({ ...bill, title: "Saved" });
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("heading", { name: "Saved" })).toBeVisible();
    await act(async () => late(bill));
    expect(screen.getByRole("heading", { name: "Saved" })).toBeVisible();
  });

  it("keeps the page when it cannot be read", async () => {
    open();
    await titleField();
    vi.mocked(api.get).mockRejectedValue(new ApiError(502, "paperless_unreachable", "x"));
    await act(async () => appEvents.emit("documentsChanged", { ids: [41] }));
    expect(screen.getByRole("heading", { name: "Electricity bill" })).toBeVisible();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("on return to the app", () => {
  afterEach(() => vi.restoreAllMocks());

  it("reads the document again, but not over unsaved changes", async () => {
    const { user } = open();
    await titleField();
    vi.mocked(api.get).mockResolvedValue({ ...bill, title: "Power bill" });
    returnAfter(31_000);
    expect(await screen.findByRole("heading", { name: "Power bill" })).toBeVisible();
    await user.type(await titleField(), " 2");
    returnAfter(62_000);
    await act(async () => {});
    expect(reads()).toBe(2);
    expect(await titleField()).toHaveValue("Power bill 2");
  });
});

it("shows the turned file and links to it, and keeps what is typed", async () => {
  const before = { ...bill, file_version: 41 };
  vi.mocked(api.get).mockResolvedValue(before);
  const rotate = vi.fn(async () => true);
  const { user } = renderRoutes(
    [
      {
        path: "/documents/:id",
        element: (
          <RotateContext.Provider value={{ rotate, pending: new Map() }}>
            <DocumentDetailPage />
          </RotateContext.Provider>
        ),
      },
    ],
    { route: "/documents/41" },
  );
  await user.type(await titleField(), " 2");
  expect(screen.getByText("preview pdf /api/v1/documents/41/preview?v=41")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "rotate" }));
  expect(rotate).toHaveBeenCalledWith(before, 90);
  await elsewhere({ file_version: 90 });
  expect(await screen.findByText("preview pdf /api/v1/documents/41/preview?v=90")).toBeVisible();
  expect(await titleField()).toHaveValue("Electricity bill 2");
  expect(screen.getByText("Unsaved changes")).toBeVisible();

  await user.click(screen.getByRole("button", { name: "Download" }));
  for (const [name, href] of [
    ["Archived PDF", "/api/v1/documents/41/download?v=90"],
    ["Original file", "/api/v1/documents/41/download?original=true&v=90"],
  ]) {
    expect(screen.getByRole("menuitem", { name })).toHaveAttribute("href", href);
  }
});
