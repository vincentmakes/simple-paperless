import { act, screen, waitFor } from "@testing-library/react";
import { api, ApiError } from "@/api/client";
import { appEvents } from "@/lib/appEvents";
import { makeTag } from "@/test/fixtures";
import { renderWithProviders, type RenderOptions } from "@/test/render";
import type { DocumentRow } from "@/types";
import { makeRow } from "./testRows";
import { useRemoveFromInbox, type RemoveFromInbox } from "./useRemoveFromInbox";

vi.mock("@/api/client", async (original) => (await import("@/test/apiMock")).mockClient(original));

const [INBOX, HOME, SCANNED, PAID] = [1, 3, 5, 6];
const REFERENCE = {
  tags: [
    makeTag(HOME, "Home"),
    makeTag(INBOX, "Inbox", { is_inbox_tag: true }),
    makeTag(PAID, "Paid", { parent: INBOX }),
    makeTag(SCANNED, "Scanned", { parent: INBOX }),
  ],
};
const BILL = makeRow(1, { title: "Water bill", tags: [HOME, INBOX] });
const LETTER = makeRow(2, { title: "Letter", tags: [INBOX] });

/** The gateway: a change waits until a test lets it through, if it has asked for that. */
let stored: Map<number, DocumentRow>;
let gate: Promise<void> | undefined;
const changed = vi.fn();
const patches = () => vi.mocked(api.patch).mock.calls;

beforeEach(() => {
  vi.clearAllMocks();
  gate = undefined;
  stored = new Map([BILL, LETTER].map((row) => [row.id, row]));
  vi.mocked(api.get).mockImplementation(async (path) => stored.get(Number(path.split("/").at(-1))) as never);
  vi.mocked(api.patch).mockImplementation(async (path, body) => {
    await gate;
    const id = Number(path.split("/").at(-1));
    const { remove_inbox_tags: flag, tags } = body as { remove_inbox_tags?: true; tags?: number[] };
    const document = stored.get(id)!;
    const left = document.tags.filter((tag) => ![INBOX, SCANNED, PAID].includes(tag));
    stored.set(id, { ...document, tags: flag ? left : tags! });
    return stored.get(id) as never;
  });
});

function setup(options: RenderOptions = {}) {
  let hook!: RemoveFromInbox;
  function Host() {
    hook = useRemoveFromInbox();
    return null;
  }
  onTestFinished(appEvents.on("documentsChanged", changed));
  const view = renderWithProviders(<Host />, { reference: REFERENCE, ...options });
  const remove = (row: DocumentRow) => act(() => hook.removeFromInbox(row));
  return { ...view, remove, hook: () => hook };
}
const undo = () => screen.findByRole("button", { name: "Undo" });

it("reads the document, sends the flag alone, and tells the list", async () => {
  const { remove } = setup();
  expect(await remove(BILL)).toBe(true);
  expect(vi.mocked(api.get).mock.calls).toEqual([["/documents/1"]]);
  expect(patches()).toEqual([["/documents/1", { remove_inbox_tags: true }]]);
  expect(changed).toHaveBeenCalledExactlyOnceWith({ ids: [1] });
  expect(await screen.findByText("Removed from the inbox")).toBeInTheDocument();
});

it("names what went along, and puts back exactly what went, onto what the answer has", async () => {
  // Since the list was loaded, somebody has added Scanned and Paid, and taken Home away.
  stored.set(1, { ...BILL, tags: [INBOX, SCANNED, PAID, 9] });
  const { remove, user } = setup();
  await remove(BILL);
  expect(await screen.findByText("Removed from the inbox, and with it: Paid, Scanned")).toBeInTheDocument();
  await user.click(await undo());
  expect(await screen.findByText("Change undone")).toBeInTheDocument();
  expect(patches()[1]).toEqual(["/documents/1", { tags: [9, INBOX, SCANNED, PAID] }]);
  expect(changed).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
});

it("does not put back a tag that was removed elsewhere before the click", async () => {
  stored.set(1, { ...BILL, tags: [HOME, INBOX] });
  const { remove, user } = setup();
  await remove({ ...BILL, tags: [HOME, INBOX, SCANNED] });
  await user.click(await undo());
  await waitFor(() => expect(patches()).toHaveLength(2));
  expect(patches()[1][1]).toEqual({ tags: [HOME, INBOX] });
});

it("changes nothing when the document has left the inbox elsewhere, and lets the list know", async () => {
  stored.set(1, { ...BILL, tags: [HOME] });
  const { remove } = setup();
  await remove(BILL);
  expect(patches()).toEqual([]);
  expect(changed).toHaveBeenCalledExactlyOnceWith({ ids: [1] });
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("says so when the document is still in the inbox", async () => {
  const { remove } = setup();
  // A workflow has put the tag back.
  vi.mocked(api.patch).mockResolvedValueOnce(BILL as never);
  await remove(BILL);
  expect(await screen.findByText(/“Water bill” is still in the inbox/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
});

it("offers Undo for the latest change only", async () => {
  const { remove, user } = setup();
  await remove(BILL);
  await undo();
  await remove(LETTER);
  await waitFor(() => expect(screen.getAllByRole("button", { name: "Undo" })).toHaveLength(1));
  await user.click(await undo());
  await waitFor(() => expect(patches()).toHaveLength(3));
  expect(patches()[2]).toEqual(["/documents/2", { tags: [INBOX] }]);
});

describe("with several on their way", () => {
  /** Lets the change of a document through when it is called. */
  function hold(id: number) {
    const answer = vi.mocked(api.patch).getMockImplementation()!;
    let open!: () => void;
    const held = new Promise<void>((resolve) => (open = resolve));
    vi.mocked(api.patch).mockImplementation(async (path, body, options) => {
      if (path === `/documents/${id}` && patches().filter(([other]) => other === path).length === 1) await held;
      return answer(path, body, options);
    });
    return open;
  }

  it("offers Undo for the last click, not for the last answer", async () => {
    const open = hold(1);
    const { hook, remove, user } = setup();
    act(() => void hook().removeFromInbox(BILL));
    await remove(LETTER);
    await undo();
    open();
    await waitFor(() => expect(hook().pending.size).toBe(0));
    // The list is told about both.
    expect(changed.mock.calls).toEqual([[{ ids: [2] }], [{ ids: [1] }]]);
    await user.click(await undo());
    await waitFor(() => expect(patches()).toHaveLength(3));
    expect(patches()[2]).toEqual(["/documents/2", { tags: [INBOX] }]);
  });

  it("still says that an earlier one is in the inbox", async () => {
    const open = hold(1);
    const { hook, remove, user } = setup();
    act(() => void hook().removeFromInbox(BILL));
    await waitFor(() => expect(patches()).toHaveLength(1));
    // A workflow puts the tag back.
    const answer = vi.mocked(api.patch).getMockImplementation()!;
    vi.mocked(api.patch).mockImplementation(async (path, body) => answer(path, body));
    await remove(LETTER);
    stored.set(1, BILL);
    vi.spyOn(stored, "set").mockImplementationOnce(() => stored);
    open();
    await waitFor(() => expect(hook().pending.size).toBe(0));
    // One message at a time: it waits for the one with Undo.
    await user.click(await undo());
    expect(await screen.findByText(/“Water bill” is still in the inbox/)).toBeInTheDocument();
  });

  it("offers it for the earlier one when the later came to nothing", async () => {
    const open = hold(1);
    const { hook, remove, user } = setup();
    act(() => void hook().removeFromInbox(BILL));
    stored.set(2, { ...LETTER, tags: [] });
    await remove(LETTER);
    open();
    await user.click(await undo());
    await waitFor(() => expect(patches()).toHaveLength(2));
    expect(patches()[1]).toEqual(["/documents/1", { tags: [HOME, INBOX] }]);
  });

  it("does not put 'Change undone' in the place of a newer Undo", async () => {
    const { hook, remove, user } = setup();
    await remove(BILL);
    let open!: () => void;
    gate = new Promise((resolve) => (open = resolve));
    await user.click(await undo());
    await waitFor(() => expect(patches()).toHaveLength(2));
    gate = undefined;
    await remove(LETTER);
    open();
    await waitFor(() => expect(hook().pending.size).toBe(0));
    expect(await undo()).toBeInTheDocument();
    expect(screen.queryByText("Change undone")).not.toBeInTheDocument();
  });
});

it("lets Undo wait for a second press on the same button, whose row has not left yet", async () => {
  const { hook, remove, user } = setup();
  await remove(BILL);
  let answer!: (row: DocumentRow) => void;
  vi.mocked(api.get).mockReturnValueOnce(new Promise((resolve) => (answer = resolve as never)));
  act(() => void hook().removeFromInbox(BILL));
  await user.click(await undo());
  expect(patches()).toHaveLength(1);
  answer(stored.get(1)!);
  expect(await screen.findByText("Change undone")).toBeInTheDocument();
  expect(patches().slice(1)).toEqual([["/documents/1", { tags: [HOME, INBOX] }]]);
});

it("names the document when Undo fails, and leaves it as it is", async () => {
  const { hook, remove, user } = setup();
  await remove(BILL);
  vi.mocked(api.patch).mockRejectedValueOnce(new ApiError(502, "upstream_error", "No"));
  await user.click(await undo());
  expect(await screen.findByText(/^“Water bill” was not changed\./)).toBeInTheDocument();
  expect(screen.queryByText("Change undone")).not.toBeInTheDocument();
  expect(changed).toHaveBeenCalledOnce();
  expect(hook().pending.size).toBe(0);
});

it.each([
  ["nobody knows what changed", {}],
  ["the document was deleted", { ids: [1], deleted: true as const }],
])("takes Undo back when %s", async (_, payload) => {
  const { remove } = setup();
  await remove(BILL);
  await undo();
  act(() => appEvents.emit("documentsChanged", payload));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument());
});

it("takes Undo back once the document was changed elsewhere, and not for another one", async () => {
  const { remove } = setup();
  await remove(BILL);
  await undo();
  act(() => appEvents.emit("documentsChanged", { ids: [2] }));
  expect(await undo()).toBeInTheDocument();
  // Its tags are not those of the answer any more.
  act(() => appEvents.emit("documentsChanged", { ids: [1] }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument());
});

it("ignores a second click on a document that is on its way, but not one on another", async () => {
  let open!: () => void;
  gate = new Promise((resolve) => (open = resolve));
  const { hook } = setup();
  let first!: Promise<boolean>;
  act(() => void (first = hook().removeFromInbox(BILL)));
  expect([...hook().pending]).toEqual([1]);
  await act(async () => expect(await hook().removeFromInbox(BILL)).toBe(true));
  act(() => void hook().removeFromInbox(LETTER));
  expect([...hook().pending]).toEqual([1, 2]);
  await waitFor(() => expect(patches()).toHaveLength(2));
  open();
  await act(async () => void (await first));
  await waitFor(() => expect(hook().pending.size).toBe(0));
  expect(patches().map(([path]) => path)).toEqual(["/documents/1", "/documents/2"]);
});

it("names the document that could not be changed, and says nothing to the list", async () => {
  const { remove, hook } = setup();
  vi.mocked(api.patch).mockRejectedValueOnce(new ApiError(403, "permission_denied", "No"));
  expect(await remove(BILL)).toBe(false);
  expect(await screen.findByText(/^“Water bill” was not changed\./)).toBeInTheDocument();
  expect(changed).not.toHaveBeenCalled();
  expect(hook().pending.size).toBe(0);
});

it("reports a document that is gone as deleted", async () => {
  const { remove } = setup();
  vi.mocked(api.get).mockRejectedValueOnce(new ApiError(404, "not_found", "Gone"));
  expect(await remove(BILL)).toBe(false);
  expect(await screen.findByText(/^“Water bill” was not changed\./)).toBeInTheDocument();
  expect(changed).toHaveBeenCalledExactlyOnceWith({ ids: [1], deleted: true });
  expect(patches()).toEqual([]);
});

describe("once the session has ended", () => {
  it("does not send the change after the read", async () => {
    const session = new AbortController();
    const { remove } = setup({ auth: { sessionSignal: session.signal } });
    vi.mocked(api.get).mockImplementationOnce(async () => {
      session.abort();
      return BILL as never;
    });
    await remove(BILL);
    expect(patches()).toEqual([]);
    expect(changed).not.toHaveBeenCalled();
  });

  it.each([
    ["succeeded", () => LETTER],
    ["failed", () => Promise.reject(new ApiError(500, "upstream_error", "No"))],
  ])("says nothing about a change that %s", async (_, answer) => {
    const session = new AbortController();
    const { remove } = setup({ auth: { sessionSignal: session.signal } });
    vi.mocked(api.patch).mockImplementationOnce(async () => {
      session.abort();
      return (await answer()) as never;
    });
    await remove(BILL);
    expect(changed).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
