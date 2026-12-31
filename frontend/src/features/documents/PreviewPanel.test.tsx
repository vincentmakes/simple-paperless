import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { api, ApiError } from "@/api/client";
import type { FilePreviewProps } from "@/components/filePreview/FilePreview";
import { useEscapeKey } from "@/hooks/useEscapeKey";
import { READ_ONLY } from "@/test/fixtures";
import { renderWithProviders, type RenderOptions } from "@/test/render";
import { buildTheme } from "@/theme";
import type { DocumentRow } from "@/types";
import PreviewPanel, { type PreviewPanelProps } from "./PreviewPanel";
import { makeRow, REFERENCE } from "./testRows";

vi.mock("@/api/client", async (original) => (await import("@/test/apiMock")).mockClient(original));

const files = vi.hoisted(() => ({ shown: [] as string[] }));
vi.mock("@/components/filePreview/FilePreview", () => ({
  default: ({ kind, url, downloadUrl, title }: FilePreviewProps) => {
    files.shown.push(url);
    return <p data-testid="file">{[kind, url, downloadUrl, title].join(" ")}</p>;
  },
}));

const BILL = makeRow(1, { title: "Water bill", correspondent: 4, tags: [3, 1] });

const actions = {
  onPrevious: vi.fn(),
  onNext: vi.fn(),
  onOpen: vi.fn(),
  onClose: vi.fn(),
  onSaved: vi.fn(),
  onLeavingInbox: vi.fn(),
  onLeftInbox: vi.fn((_id: number) => false),
  onDetailsOpenChange: vi.fn(),
};
const get = vi.mocked(api.get);
const patch = vi.mocked(api.patch);
/** What the server has. */
let stored: Map<number, DocumentRow>;
beforeEach(() => {
  vi.clearAllMocks();
  files.shown = [];
  stored = new Map();
  const idOf = (path: string) => Number(path.split("/").at(-1));
  get.mockImplementation(async (path) => stored.get(idOf(path)) as never);
  patch.mockImplementation(async (path, body) => {
    const id = idOf(path);
    stored.set(id, { ...stored.get(id)!, ...(body as object) });
    return stored.get(id) as never;
  });
});

async function setup(props: Partial<PreviewPanelProps> = {}, options: RenderOptions = {}) {
  let show!: (row: DocumentRow | null) => void;
  function Host() {
    const [row, set] = useState<DocumentRow | null>(BILL);
    show = set;
    // As the page does it.
    useEscapeKey(row !== null, actions.onClose);
    return <PreviewPanel detailsOpen {...actions} {...props} row={row} />;
  }
  stored.set(BILL.id, BILL);
  const view = renderWithProviders(<Host />, { reference: REFERENCE, ...options });
  const wasRead = async (id: number) => {
    await waitFor(() => expect(get.mock.calls.at(-1)?.[0]).toBe(`/documents/${id}`));
    await act(async () => {});
  };
  if (!props.covered) await wasRead(BILL.id);
  const setRow = (row: DocumentRow | null) => {
    if (row) stored.set(row.id, row);
    show(row);
  };
  return { ...view, setRow, wasRead };
}
const panel = () => screen.getByRole("complementary", { name: "Document preview" });

it("says what the list knows, and shows the file", async () => {
  await setup({ detailsOpen: false });
  expect(within(panel()).getByRole("heading", { name: "Water bill" })).toBeInTheDocument();
  expect(panel()).toHaveTextContent("Aqua Water · Jan 15, 2026");
  expect(screen.getByTestId("file")).toHaveTextContent(
    "pdf /api/v1/documents/1/preview /api/v1/documents/1/download Water bill",
  );
});

it("has a button for each way on", async () => {
  const { user } = await setup();
  for (const [name, action] of [
    ["Previous document", actions.onPrevious],
    ["Next document", actions.onNext],
    ["Open", actions.onOpen],
    ["Close preview", actions.onClose],
  ] as const) {
    await user.click(screen.getByRole("button", { name }));
    expect(action).toHaveBeenCalledTimes(1);
  }
});

it("stops at the first and the last row", async () => {
  await setup({ onPrevious: undefined, onNext: undefined });
  expect(screen.getByRole("button", { name: "Previous document" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Next document" })).toBeDisabled();
});

it("names each document at once, but fetches only the one you stay on", async () => {
  const { setRow } = await setup();
  for (const id of [2, 3, 4]) {
    act(() => setRow(makeRow(id)));
    // Without an `await`: on a slow machine, the panel would settle on the document meanwhile.
    expect(screen.getByRole("heading", { name: `Document ${id}` })).toBeInTheDocument();
    expect(screen.queryByTestId("file")).not.toBeInTheDocument();
  }
  expect(await screen.findByText(/documents\/4\/preview/)).toBeInTheDocument();
  expect([...new Set(files.shown)]).toEqual([
    "/api/v1/documents/1/preview",
    "/api/v1/documents/4/preview",
  ]);
});

it("is out of reach while something covers the window, and keeps its file", async () => {
  await setup({ covered: true });
  expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
  expect(screen.getByTestId("file")).not.toBeVisible();
  expect(screen.getByTestId("file").closest("[inert]")).not.toBeNull();
});

it("is not part of the page around it", async () => {
  const { container } = await setup();
  expect(container).not.toContainElement(panel());
  // The list beside it stays in use, so nothing may be hidden for it.
  expect(container.closest("[aria-hidden]")).toBeNull();
});

it("is gone after it closed", async () => {
  const { setRow } = await setup();
  act(() => setRow(null));
  await waitFor(() => expect(screen.queryByRole("complementary")).not.toBeInTheDocument());
});

it("names the storage path, also a hidden one", async () => {
  const { setRow } = await setup({ detailsOpen: false });
  expect(panel()).not.toHaveTextContent("Finance/Bank");
  act(() => setRow(makeRow(2, { storage_path: 11 })));
  expect(panel()).toHaveTextContent("Jan 15, 2026 · Finance/Bank");
  act(() => setRow(makeRow(3, { storage_path: 99 })));
  expect(panel()).toHaveTextContent("Jan 15, 2026 · Not visible to you");
});

const button = (name: string | RegExp) => within(panel()).getByRole("button", { name });
const sent = () => patch.mock.calls.map(([path, body]) => [path, body]);

describe("the title", () => {
  const field = () => screen.getByRole("textbox", { name: "Title" });

  it.each(["click", "Enter", "F2"])("turns into a field with %s, and Enter saves", async (how) => {
    const { user } = await setup();
    const title = button("Water bill");
    expect(title).toHaveAccessibleDescription("Edit title");
    if (how === "click") await user.click(title);
    else {
      act(() => title.focus());
      await user.keyboard(`{${how}}`);
    }
    expect(field()).toHaveFocus();
    // It is selected, so typing replaces it.
    await user.keyboard("Gas bill{Enter}");
    expect(sent()).toEqual([["/documents/1", { title: "Gas bill" }]]);
    expect(button("Gas bill")).toHaveFocus();
    expect(await screen.findByText("Title changed")).toBeInTheDocument();
  });

  it("saves when the field is left", async () => {
    const { user } = await setup();
    await user.click(button("Water bill"));
    await user.keyboard("Gas bill");
    await user.click(screen.getByTestId("file"));
    expect(sent()).toEqual([["/documents/1", { title: "Gas bill" }]]);
    expect(button("Gas bill")).toBeInTheDocument();
  });

  it("is not saved when nothing was typed, although it has changed on the server meanwhile", async () => {
    const { user, setRow, wasRead } = await setup();
    await user.click(button("Water bill"));
    act(() => setRow({ ...BILL, title: "Water bill 2026" }));
    await wasRead(1);
    await user.click(screen.getByTestId("file"));
    expect(button("Water bill 2026")).toBeInTheDocument();
    expect(patch).not.toHaveBeenCalled();
  });

  it("goes back with Escape, which leaves the panel open", async () => {
    const { user } = await setup();
    await user.click(button("Water bill"));
    await user.keyboard("Gas{Escape}");
    expect(button("Water bill")).toHaveFocus();
    expect(patch).not.toHaveBeenCalled();
    expect(actions.onClose).not.toHaveBeenCalled();
    await user.keyboard("{Escape}");
    expect(actions.onClose).toHaveBeenCalledTimes(1);
  });

  it("stays open while it is empty", async () => {
    const { user } = await setup();
    await user.click(button("Water bill"));
    await user.clear(field());
    await user.keyboard("{Enter}");
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a title.");
    expect(field()).toHaveFocus();
    expect(patch).not.toHaveBeenCalled();
  });

  it("says below the title why it was refused", async () => {
    const { user } = await setup();
    patch.mockRejectedValue(new ApiError(422, "validation_error", "x", { title: ["it is taken."] }));
    await user.click(button("Water bill"));
    await user.keyboard("Taken{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("It is taken.");
    expect(button("Water bill")).toBeInTheDocument();
  });

  it("does not carry what is typed over to the next document", async () => {
    const { user, setRow } = await setup();
    await user.click(button("Water bill"));
    await user.keyboard("Half a na");
    act(() => setRow(makeRow(2)));
    expect(button("Document 2")).toBeInTheDocument();
    expect(sent().filter(([path]) => path === "/documents/2")).toEqual([]);
  });
});

it("keeps the offer to undo when Escape leaves the title", async () => {
  const { user } = await setup();
  await user.click(button("Remove tag Inbox"));
  await screen.findByRole("button", { name: "Undo" });
  await user.click(button("Water bill"));
  await user.keyboard("{Escape}");
  expect(button("Water bill")).toHaveFocus();
  // The message would slide out first.
  await new Promise((resolve) => setTimeout(resolve, 400));
  expect(screen.getByRole("button", { name: "Undo" })).toBeInTheDocument();
});

describe("the tags", () => {
  it("go with their own button, and the focus stays near", async () => {
    const { user } = await setup();
    // Inbox first, as everywhere.
    const names = within(panel()).getAllByRole("button", { name: /^Remove tag/ });
    expect(names.map((x) => x.getAttribute("aria-label"))).toEqual(["Remove tag Inbox", "Remove tag Home"]);
    await user.click(button("Remove tag Inbox"));
    expect(sent()).toEqual([["/documents/1", { tags: [3] }]]);
    await waitFor(() => expect(button("Remove tag Home")).toHaveFocus());
    await user.click(button("Remove tag Home"));
    await waitFor(() => expect(button("Add tag")).toHaveFocus());
  });

  it("are added from a list that stays open for more", async () => {
    const { user, setRow } = await setup();
    act(() => setRow({ ...BILL, tags: [] }));
    await user.click(button("Add tag"));
    const picker = within(await screen.findByRole("dialog", { name: "Add tag" }));
    expect(picker.getByRole("combobox", { name: "Find a tag" })).toHaveFocus();
    await user.click(picker.getByRole("option", { name: /^Bank/ }));
    expect(sent().at(-1)).toEqual(["/documents/1", { tags: [2] }]);
    await waitFor(() => expect(picker.queryByRole("option", { name: /^Bank/ })).not.toBeInTheDocument());
    // In full: then the field has nothing left to fill in.
    await user.keyboard("Home{Enter}");
    await waitFor(() => expect(sent().at(-1)).toEqual(["/documents/1", { tags: [2, 3] }]));
    expect(picker.getByRole("combobox")).toHaveValue("");
    expect(picker.getByRole("combobox")).toHaveFocus();
    expect(picker.getByRole("option", { name: /^Inbox/ })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(actions.onClose).not.toHaveBeenCalled();
    expect(button("Add tag")).toHaveFocus();
  });

  it("can be created on the way", async () => {
    vi.mocked(api.post).mockResolvedValue({ ...REFERENCE.tags[0], id: 50, name: "Garden" });
    const { user } = await setup();
    await user.click(button("Add tag"));
    await user.keyboard("Garden");
    await user.click(await screen.findByRole("option", { name: /Create/ }));
    await waitFor(() => expect(sent()).toEqual([["/documents/1", { tags: [3, 1, 50] }]]));
    // Ready for the next one.
    const field = screen.getByRole("combobox", { name: "Find a tag" });
    expect(field).toHaveValue("");
    expect(field).toHaveFocus();
    expect(screen.getByRole("option", { name: /^Bank/ })).toBeInTheDocument();
  });
});

describe("the fields", () => {
  const box = (name: string) => within(panel()).getByRole("combobox", { name });

  it.each([
    ["Correspondent", "Zenith", { correspondent: 3 }],
    ["Document type", "Invoice", { document_type: 6 }],
    ["Storage path", "Home/Contracts", { storage_path: 14 }],
  ])("save the %s that is picked", async (label, option, body) => {
    const { user } = await setup();
    await user.click(box(label));
    await user.click(await screen.findByRole("option", { name: new RegExp(`^${option}`) }));
    expect(sent()).toEqual([["/documents/1", body]]);
    expect(box(label)).toHaveFocus();
  });

  it("do not take an emptied text for None, but take None and the clear button", async () => {
    const { user } = await setup();
    await user.click(box("Correspondent"));
    await user.clear(box("Correspondent"));
    expect(patch).not.toHaveBeenCalled();
    await user.keyboard("zen{Enter}");
    expect(sent()).toEqual([["/documents/1", { correspondent: 3 }]]);
    await user.click(box("Correspondent"));
    // Shown on hover and focus only, which jsdom does not follow.
    await user.click(screen.getByTitle("Clear"));
    await waitFor(() => expect(sent().at(-1)).toEqual(["/documents/1", { correspondent: null }]));
  });

  it("close their list with Escape, not the panel", async () => {
    const { user } = await setup();
    await user.click(box("Correspondent"));
    await screen.findByRole("listbox");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("listbox")).not.toBeInTheDocument());
    expect(actions.onClose).not.toHaveBeenCalled();
  });

  it("say why a value was refused, and show the stored one again", async () => {
    const reason = { storage_path: ["not for this type."] };
    patch.mockRejectedValue(new ApiError(422, "validation_error", "x", reason));
    const { user } = await setup();
    await user.click(box("Storage path"));
    await user.click(await screen.findByRole("option", { name: /^Finance\/Bank/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Not for this type.");
    expect(box("Storage path")).toBeInvalid();
    expect(box("Storage path")).not.toHaveValue("Finance/Bank");
  });

  it("have no storage path for someone who may not see any", async () => {
    await setup({}, { bootstrap: { permissions: ["view_document", "change_document"] } });
    expect(within(panel()).queryByRole("combobox", { name: "Storage path" })).not.toBeInTheDocument();
  });
});

describe("the date", () => {
  const date = () => within(panel()).getByLabelText("Date created");

  it("is saved at once from the calendar", async () => {
    await setup();
    fireEvent.change(date(), { target: { value: "2026-02-03" } });
    expect(sent()).toEqual([["/documents/1", { created: "2026-02-03" }]]);
  });

  it("waits for the end of typing", async () => {
    await setup();
    fireEvent.keyDown(date(), { key: "2" });
    fireEvent.change(date(), { target: { value: "0002-01-15" } });
    fireEvent.change(date(), { target: { value: "2025-01-15" } });
    expect(patch).not.toHaveBeenCalled();
    fireEvent.keyDown(date(), { key: "Enter" });
    expect(sent()).toEqual([["/documents/1", { created: "2025-01-15" }]]);
  });

  it("is refused when it is empty, and restored by Escape", async () => {
    await setup();
    fireEvent.keyDown(date(), { key: "Backspace" });
    fireEvent.change(date(), { target: { value: "" } });
    fireEvent.blur(date());
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a valid date.");
    fireEvent.keyDown(date(), { key: "Escape" });
    expect(date()).toHaveValue("2026-01-15");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(patch).not.toHaveBeenCalled();
    expect(actions.onClose).not.toHaveBeenCalled();
  });
});

it("folds its details into one line", async () => {
  const { user } = await setup();
  expect(button("Hide details")).toHaveAttribute("aria-expanded", "true");
  await user.click(button("Hide details"));
  expect(actions.onDetailsOpenChange).toHaveBeenCalledWith(false);
});

it.each([
  ["the document may not be changed", { ...BILL, user_can_change: false }, undefined],
  ["the user may change none", BILL, READ_ONLY],
])("only shows when %s", async (_why, row, permissions) => {
  const { setRow } = await setup({}, permissions && { bootstrap: { permissions } });
  act(() => setRow(row));
  await waitFor(() => expect(within(panel()).queryByRole("combobox")).not.toBeInTheDocument());
  expect(within(panel()).getByRole("heading", { name: "Water bill" })).toBeInTheDocument();
  expect(panel()).toHaveTextContent("Aqua Water · Jan 15, 2026");
  expect(panel()).toHaveTextContent(/Inbox.*Home/);
  expect(within(panel()).queryByRole("combobox")).not.toBeInTheDocument();
  const names = within(panel()).getAllByRole("button").map((x) => x.getAttribute("aria-label") ?? x.textContent);
  expect(names).toEqual(["Previous document", "Next document", "Open", "Close preview"]);
});

describe("Remove from inbox", () => {
  const NAME = "Remove from inbox";
  const done = () => within(panel()).queryByRole("button", { name: NAME });

  it("takes the document out of the inbox, and leaves the last one in the panel with Next at hand", async () => {
    const { user } = await setup();
    patch.mockResolvedValue({ ...BILL, tags: [3] } as never);
    await user.click(done()!);
    expect(sent()).toEqual([["/documents/1", { remove_inbox_tags: true }]]);
    expect(await screen.findByRole("button", { name: "Undo" })).toBeInTheDocument();
    expect(actions.onLeftInbox.mock.calls).toEqual([[1]]);
    await waitFor(() => expect(done()).not.toBeInTheDocument());
    expect(within(panel()).getByRole("heading", { name: "Water bill" })).toBeInTheDocument();
    expect(button("Next document")).toHaveFocus();
    expect(actions.onNext).not.toHaveBeenCalled();
  });

  it("is the round green one, as large as those beside it", async () => {
    await setup();
    const { main, contrastText } = buildTheme("light").palette.success;
    expect(done()).toHaveStyle({ backgroundColor: main, color: contrastText, borderRadius: "999px" });
    const padding = (element: HTMLElement) => getComputedStyle(element).padding;
    expect(padding(done()!)).toBe(padding(button("Next document")));
    expect(done()!.querySelector('[data-icon="outbox"]')).toBeInTheDocument();
    expect(done()!.querySelector('[data-icon="check"]')).not.toBeInTheDocument();
  });

  it("keeps the focus in the panel at the last document too", async () => {
    const { user } = await setup({ onNext: undefined });
    patch.mockResolvedValue({ ...BILL, tags: [3] } as never);
    await user.click(done()!);
    await waitFor(() => expect(button("Open")).toHaveFocus());
    expect(done()).not.toBeInTheDocument();
  });

  /** The answer to the request comes when the test says so. */
  const hold = () => {
    let settle!: { ok: () => Promise<void>; fail: () => Promise<void> };
    patch.mockImplementation(
      (path) =>
        new Promise((resolve, reject) => {
          const document = stored.get(Number(path.split("/").at(-1)))!;
          settle = {
            ok: () => act(async () => resolve({ ...document, tags: [3] } as never)),
            fail: () => act(async () => reject(new ApiError(403, "permission_denied", "No"))),
          };
        }),
    );
    return { ok: () => settle.ok(), fail: () => settle.fail() };
  };

  it("is busy while the document is on its way, keeps the focus and ignores a second press", async () => {
    const answer = hold();
    const { user } = await setup();
    act(() => done()!.focus());
    await user.keyboard("{Enter}");
    expect(done()).toHaveAttribute("aria-disabled", "true");
    expect(done()).toHaveAttribute("aria-busy", "true");
    expect(within(done()!).getByRole("progressbar")).toBeInTheDocument();
    expect(done()).toHaveFocus();
    await user.keyboard("{Enter}");
    await user.click(done()!);
    expect(sent()).toHaveLength(1);
    expect(actions.onLeavingInbox).toHaveBeenCalledTimes(1);
    expect(actions.onLeavingInbox.mock.invocationCallOrder[0]).toBeLessThan(patch.mock.invocationCallOrder[0]);
    await answer.fail();
    expect(done()).toHaveAttribute("aria-disabled", "false");
    expect(done()).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(sent()).toHaveLength(2);
  });

  it("is the same button at the next document, with the focus, and ignores Enter that is still held down", async () => {
    const answer = hold();
    const { user, setRow, wasRead } = await setup();
    actions.onLeftInbox.mockImplementationOnce(() => {
      setRow(makeRow(2, { title: "Reminder", tags: [1] }));
      return true;
    });
    const before = done();
    await user.click(before!);
    await answer.ok();
    expect(within(panel()).getByRole("heading", { name: "Reminder" })).toBeInTheDocument();
    expect(done()).toBe(before);
    expect(before).toHaveFocus();
    expect(before).toHaveAttribute("aria-busy", "false");
    await wasRead(2);
    expect(fireEvent.keyDown(before!, { key: "Enter", repeat: true })).toBe(false);
    expect(sent()).toHaveLength(1);
    await user.keyboard("{Enter}");
    expect(sent().at(-1)).toEqual(["/documents/2", { remove_inbox_tags: true }]);
  });

  it("ignores the second half of a double click once the panel has gone on, but not the click after it", async () => {
    const answer = hold();
    const { setRow, wasRead } = await setup();
    actions.onLeftInbox.mockImplementationOnce(() => {
      setRow(makeRow(2, { title: "Reminder", tags: [1] }));
      return true;
    });
    fireEvent.click(done()!, { detail: 1 });
    await answer.ok();
    expect(within(panel()).getByRole("heading", { name: "Reminder" })).toBeInTheDocument();
    await wasRead(2);
    fireEvent.click(done()!, { detail: 2 });
    expect(sent()).toHaveLength(1);
    fireEvent.click(done()!, { detail: 3 });
    await waitFor(() => expect(sent().at(-1)).toEqual(["/documents/2", { remove_inbox_tags: true }]));
  });

  it("takes a fast second click for the same document after the first has failed", async () => {
    const answer = hold();
    await setup();
    fireEvent.click(done()!, { detail: 1 });
    await answer.fail();
    fireEvent.click(done()!, { detail: 2 });
    await waitFor(() => expect(sent()).toHaveLength(2));
  });

  it("does not take the focus from where the user has moved it", async () => {
    const answer = hold();
    const { user } = await setup();
    await user.click(done()!);
    act(() => button("Close preview").focus());
    await answer.ok();
    expect(done()).not.toBeInTheDocument();
    expect(button("Close preview")).toHaveFocus();
  });

  it("is only there for a document in the inbox", async () => {
    const { setRow, wasRead } = await setup();
    expect(done()).toBeInTheDocument();
    act(() => setRow(makeRow(2, { tags: [3] })));
    await wasRead(2);
    expect(done()).not.toBeInTheDocument();
  });
});

describe("Analyse again", () => {
  const on: RenderOptions = { bootstrap: { rescan_tag: "Bank" } };
  const analyse = () => within(panel()).queryByRole("button", { name: "Analyse again" });
  const WAITING = "Waiting for analysis";

  it("gives the document the tag, and says that it waits in place of the button", async () => {
    const { user } = await setup({}, on);
    expect(analyse()).toBeInTheDocument();
    await user.click(analyse()!);
    expect(sent()).toEqual([["/documents/1", { tags: [3, 1, 2] }]]);
    expect(await screen.findByText("Marked to be analysed again")).toBeInTheDocument();
    expect(within(panel()).getByText(WAITING)).toBeInTheDocument();
    expect(analyse()).not.toBeInTheDocument();
    // Not on a button, where Enter would do something else.
    expect(within(panel()).getByText(WAITING).parentElement).toHaveFocus();
    // Undo brings the button back.
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(analyse()).toBeInTheDocument());
    expect(sent().at(-1)).toEqual(["/documents/1", { tags: [3, 1] }]);
    expect(within(panel()).queryByText(WAITING)).not.toBeInTheDocument();
  });

  it.each<[string, RenderOptions]>([
    ["no tag is set", {}],
    ["there is no such tag", { bootstrap: { rescan_tag: "ai-process" } }],
    ["the user may change nothing", { bootstrap: { rescan_tag: "Bank", permissions: READ_ONLY } }],
  ])("is not there if %s", async (_, options) => {
    await setup({}, options);
    expect(analyse()).not.toBeInTheDocument();
    expect(within(panel()).queryByText(WAITING)).not.toBeInTheDocument();
  });

  it("is not there for a document that the user may only look at", async () => {
    const { setRow, wasRead } = await setup({}, on);
    act(() => setRow(makeRow(2, { user_can_change: false })));
    await wasRead(2);
    expect(analyse()).not.toBeInTheDocument();
  });
});

it("shows the file of the version that the document has", async () => {
  const { setRow } = await setup();
  act(() => setRow({ ...BILL, file_version: 8, modified: "2026-02-01T10:00:00Z" }));
  expect(await screen.findByText(/documents\/1\/preview\?v=8/)).toBeInTheDocument();
});
