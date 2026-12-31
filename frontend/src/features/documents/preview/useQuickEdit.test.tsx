import { act, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { api, ApiError } from "@/api/client";
import { appEvents } from "@/lib/appEvents";
import { makeTag, NESTED_TAGS } from "@/test/fixtures";
import { renderWithProviders, type RenderOptions } from "@/test/render";
import type { DocumentPatch, DocumentRow, ReferenceLists } from "@/types";
import { makeRow, REFERENCE } from "../testRows";
import { useQuickEdit, type QuickEdit } from "./useQuickEdit";

vi.mock("@/api/client", async (original) => (await import("@/test/apiMock")).mockClient(original));

const BILL = makeRow(1, { title: "Water bill", correspondent: 4, storage_path: 99, tags: [3] });
const LETTER = makeRow(2, { title: "Letter" });

/** The gateway: answers only when told to, from what it has stored by then. */
let stored: Map<number, DocumentRow>;
let requests: { id: number; patch: DocumentPatch; ok: () => Promise<void>; fail: (err: unknown) => Promise<void> }[];
/** Answers at once with what is stored, unless a test holds the answers back. */
let reads: { id: number; ok: () => Promise<void>; fail: (err: unknown) => Promise<void> }[];
let holdReads: boolean;
const changed = vi.fn();
const onSaved = vi.fn();
/** Whether the panel goes on to another document. */
const onLeftInbox = vi.fn((_id: number) => false);
let clock = 0;

beforeEach(() => {
  vi.clearAllMocks();
  onLeftInbox.mockReset().mockReturnValue(false);
  requests = [];
  reads = [];
  holdReads = false;
  vi.mocked(api.get).mockImplementation((path) => {
    const id = Number(path.split("/").at(-1));
    const answer = () => ({ ...stored.get(id)!, content: "", notes: [] }) as never;
    return new Promise((resolve, reject) => {
      reads.push({
        id,
        ok: () => act(async () => resolve(answer())),
        fail: (err) => act(async () => reject(err)),
      });
      if (!holdReads) resolve(answer());
    });
  });
  stored = new Map([BILL, LETTER].map((row) => [row.id, row]));
  vi.mocked(api.patch).mockImplementation((path, body) => {
    const id = Number(path.split("/").at(-1));
    const patch = body as DocumentPatch;
    return new Promise((resolve, reject) => {
      requests.push({
        id,
        patch,
        ok: () =>
          act(async () => {
            clock += 1;
            const modified = new Date(Date.UTC(2030, 0, 1, 0, 0, clock)).toISOString();
            stored.set(id, { ...stored.get(id)!, ...patch, modified } as DocumentRow);
            resolve({ ...stored.get(id)!, content: "", notes: [] } as never);
          }),
        fail: (err) => act(async () => reject(err)),
      });
    });
  });
});

type Shown = { open?: boolean; covered?: boolean };

/** What someone else did, or a workflow. `modified` stays, as it may on the server. */
const elsewhere = (id: number, change: Partial<DocumentRow>) =>
  stored.set(id, { ...stored.get(id)!, ...change });

function mount(
  first: DocumentRow = BILL,
  reference: Partial<ReferenceLists> = REFERENCE,
  options: RenderOptions = {},
) {
  let edit!: QuickEdit;
  let show!: (row: DocumentRow) => void;
  let setShown!: (shown: Shown) => void;
  function Host() {
    const [row, setRow] = useState(first);
    const [{ open = true, covered = false }, set] = useState<Shown>({});
    show = setRow;
    setShown = set;
    edit = useQuickEdit(row, onSaved, { open, covered, onLeftInbox })!;
    return null;
  }
  const off = appEvents.on("documentsChanged", changed);
  onTestFinished(off);
  const view = renderWithProviders(<Host />, { reference, ...options });
  /** The panel has settled on its document and asked for it. */
  const wasRead = async (times = 1) => {
    await waitFor(() => expect(reads).toHaveLength(times));
    await act(async () => {});
  };
  return {
    ...view,
    wasRead,
    edit: () => edit,
    do: (action: (edit: QuickEdit) => void) => act(() => action(edit)),
    show: (row: DocumentRow) => act(() => show(row)),
    panel: (shown: Shown) => act(() => setShown(shown)),
  };
}

/** With the document as the server has it, which is how it is in the list. */
async function setup(first?: DocumentRow, reference?: Partial<ReferenceLists>) {
  const view = mount(first, reference);
  await view.wasRead();
  return view;
}
const refused = (fields: Record<string, string[]>) =>
  new ApiError(422, "validation_error", "Refused", fields);

it.each([
  ["title", "Gas bill"],
  ["correspondent", 3],
  ["document_type", 6],
  ["storage_path", 11],
  ["created", "2025-02-03"],
] as const)("sends the %s, and nothing but it", async (field, value) => {
  const view = await setup();
  view.do((edit) => edit.set(field, value as never));
  expect(view.edit().document[field]).toBe(value);
  expect(requests.map(({ id, patch }) => [id, patch])).toEqual([[1, { [field]: value }]]);
  expect(changed).not.toHaveBeenCalled();
  await requests[0].ok();
  expect(changed).toHaveBeenCalledWith({ ids: [1] });
  expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ id: 1, [field]: value }));
  expect(onSaved.mock.calls[0][0]).not.toHaveProperty("content");
  expect(await screen.findByRole("button", { name: "Undo" })).toBeInTheDocument();
});

it("sends nothing when nothing changed", async () => {
  const view = await setup();
  view.do((edit) => {
    expect(edit.set("title", " Water bill ")).toBe(true);
    edit.set("correspondent", 4);
    edit.set("storage_path", 99);
    edit.addTag(3);
    edit.removeTag(2);
  });
  expect(requests).toEqual([]);
});

it("refuses an empty title and date by itself", async () => {
  const view = await setup();
  view.do((edit) => {
    expect(edit.set("title", "  ")).toBe(false);
    expect(edit.set("created", "")).toBe(false);
  });
  expect(view.edit().errors).toEqual({ title: "Enter a title.", created: "Enter a valid date." });
  expect(view.edit().document).toEqual(BILL);
  expect(requests).toEqual([]);
  view.do((edit) => edit.clearError("title"));
  expect(view.edit().errors.title).toBeUndefined();
});

it("takes a refused value back and says why at the field", async () => {
  const view = await setup();
  view.do((edit) => edit.set("title", "Taken"));
  await requests[0].fail(refused({ title: ["this title is taken."] }));
  expect(view.edit().document.title).toBe("Water bill");
  expect(view.edit().errors.title).toBe("This title is taken.");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(changed).not.toHaveBeenCalled();
  view.do((edit) => edit.set("title", "Free"));
  expect(view.edit().errors.title).toBeUndefined();
});

it("reports every other failure as a message", async () => {
  const view = await setup();
  view.do((edit) => edit.set("correspondent", 3));
  await requests[0].fail(new ApiError(403, "permission_denied", "No"));
  expect(await screen.findByRole("alert")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
  expect(view.edit().document.correspondent).toBe(4);
});

it("undoes a change with a request of the same kind, once", async () => {
  const view = await setup();
  view.do((edit) => edit.set("correspondent", 3));
  await requests[0].ok();
  expect(await screen.findByText("Correspondent changed")).toBeInTheDocument();
  await view.user.click(screen.getByRole("button", { name: "Undo" }));
  expect(requests[1].patch).toEqual({ correspondent: 4 });
  expect(view.edit().document.correspondent).toBe(4);
  await requests[1].ok();
  expect(await screen.findByText("Change undone")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
  expect(requests).toHaveLength(2);
});

it("offers Undo for the latest change only, and leaves the ones before it", async () => {
  const view = await setup();
  view.do((edit) => edit.addTag(1));
  await requests[0].ok();
  view.do((edit) => edit.addTag(2));
  await requests[1].ok();
  expect(await screen.findByText("Tag “Bank” added")).toBeInTheDocument();
  await waitFor(() => expect(screen.getAllByRole("button", { name: "Undo" })).toHaveLength(1));
  await view.user.click(screen.getByRole("button", { name: "Undo" }));
  expect(requests[2].patch).toEqual({ tags: [3, 1] });
});

it("sends two quick changes of the tags one after the other, and keeps both", async () => {
  const view = await setup();
  view.do((edit) => {
    edit.addTag(1);
    edit.addTag(2);
  });
  expect(view.edit().document.tags).toEqual([3, 1, 2]);
  expect(requests.map(({ patch }) => patch)).toEqual([{ tags: [3, 1] }]);
  await requests[0].ok();
  // The answer to the first one does not take the second one off the screen.
  expect(view.edit().document.tags).toEqual([3, 1, 2]);
  expect(requests[1].patch).toEqual({ tags: [3, 1, 2] });
  await requests[1].ok();
  expect(view.edit().document.tags).toEqual([3, 1, 2]);
});

it("builds a change on what is stored when the one before it failed", async () => {
  const view = await setup();
  view.do((edit) => {
    edit.addTag(1);
    edit.removeTag(3);
  });
  await requests[0].fail(new ApiError(503, "upstream_unreachable", "x"));
  expect(requests[1].patch).toEqual({ tags: [] });
  expect(view.edit().document.tags).toEqual([]);
});

it("does not let a late answer overwrite a newer value", async () => {
  const view = await setup();
  view.do((edit) => edit.set("title", "First"));
  view.do((edit) => edit.set("title", "Second"));
  await requests[0].ok();
  expect(view.edit().document.title).toBe("Second");
  expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
  await requests[1].ok();
  expect(view.edit().document.title).toBe("Second");
  // An older copy of the row, from a list that was on its way.
  view.show({ ...BILL });
  expect(view.edit().document.title).toBe("Second");
  // One that somebody else changed since.
  elsewhere(1, { title: "Third", modified: "2031-01-01T00:00:00Z" });
  view.show({ ...BILL, title: "Third", modified: "2031-01-01T00:00:00Z" });
  expect(view.edit().document.title).toBe("Third");
});

it("leaves a storage path alone that the user cannot see", async () => {
  const view = await setup();
  view.do((edit) => {
    edit.set("title", "Gas bill");
    edit.addTag(1);
    edit.set("document_type", 6);
  });
  for (const i of [0, 1, 2]) await requests[i].ok();
  expect(requests).toHaveLength(3);
  for (const { patch } of requests) expect(patch).not.toHaveProperty("storage_path");
  expect(view.edit().document.storage_path).toBe(99);
});

describe("when the panel has moved on", () => {
  it("finishes what was asked for, and says nothing at the other document", async () => {
    const view = await setup();
    view.do((edit) => {
      edit.set("title", "Gas bill");
      edit.addTag(1);
    });
    view.show(LETTER);
    expect(view.edit().document).toEqual(LETTER);
    await requests[0].ok();
    await requests[1].ok();
    expect(requests.map(({ id }) => id)).toEqual([1, 1]);
    expect(changed).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(view.edit().document).toEqual(LETTER);
    view.show(BILL);
    expect(view.edit().document).toMatchObject({ title: "Gas bill", tags: [3, 1] });
  });

  it("names the document of a change that failed", async () => {
    const view = await setup();
    view.do((edit) => edit.set("title", "Taken"));
    view.show(LETTER);
    await requests[0].fail(refused({ title: ["this title is taken."] }));
    expect(view.edit().errors).toEqual({});
    expect(view.edit().document).toEqual(LETTER);
    expect(await screen.findByText(/^“Water bill” was not changed\./)).toBeInTheDocument();
    view.show(BILL);
    expect(view.edit().document.title).toBe("Water bill");
  });

  it("takes the offer to undo away", async () => {
    const view = await setup();
    view.do((edit) => edit.addTag(1));
    await requests[0].ok();
    await screen.findByRole("button", { name: "Undo" });
    view.show(LETTER);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument());
  });

  it("does not wait for the other document", async () => {
    const view = await setup();
    view.do((edit) => edit.addTag(1));
    view.show(LETTER);
    await view.wasRead(2);
    view.do((edit) => edit.addTag(2));
    expect(requests.map(({ id, patch }) => [id, patch])).toEqual([
      [1, { tags: [3, 1] }],
      [2, { tags: [2] }],
    ]);
  });

  it("keeps a late change with the document it was made for", async () => {
    const view = await setup();
    const { addTag } = view.edit();
    view.show(LETTER);
    view.do(() => addTag(1));
    expect(requests.map(({ id }) => id)).toEqual([1]);
  });
});

describe("the document as the server has it", () => {
  const PAID = 2;
  const TAX = 1;
  const ids = () => reads.map(({ id }) => id);
  const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 250)));

  it("keeps a tag that was added elsewhere since the list was loaded", async () => {
    elsewhere(1, { tags: [3, PAID] });
    const view = await setup();
    expect(view.edit().document.tags).toEqual([3, PAID]);
    view.do((edit) => edit.addTag(TAX));
    expect(requests.map(({ patch }) => patch)).toEqual([{ tags: [3, PAID, TAX] }]);
  });

  it("holds a change back until it is known, and loses none", async () => {
    holdReads = true;
    elsewhere(1, { tags: [3, PAID], title: "Water bill 2026" });
    const view = mount();
    view.do((edit) => {
      edit.addTag(TAX);
      edit.set("correspondent", 3);
    });
    expect(view.edit().document).toMatchObject({ tags: [3, TAX], correspondent: 3 });
    await settle();
    expect(ids()).toEqual([1]);
    expect(requests).toEqual([]);
    await reads[0].ok();
    expect(view.edit().document).toMatchObject({
      title: "Water bill 2026",
      tags: [3, PAID, TAX],
      correspondent: 3,
    });
    await requests[0].ok();
    await requests[1].ok();
    expect(requests.map(({ patch }) => patch)).toEqual([{ tags: [3, PAID, TAX] }, { correspondent: 3 }]);
    expect(ids()).toEqual([1]);
  });

  it("finishes a change that was waiting when the panel moved on", async () => {
    holdReads = true;
    elsewhere(1, { tags: [3, PAID] });
    const view = mount();
    view.do((edit) => edit.addTag(TAX));
    view.show(LETTER);
    await reads[0].ok();
    expect(requests.map(({ id, patch }) => [id, patch])).toEqual([[1, { tags: [3, PAID, TAX] }]]);
  });

  it("puts back what was stored right before the change", async () => {
    elsewhere(1, { correspondent: null });
    const view = await setup();
    view.do((edit) => edit.set("correspondent", 3));
    await requests[0].ok();
    await view.user.click(await screen.findByRole("button", { name: "Undo" }));
    expect(requests[1].patch).toEqual({ correspondent: null });
  });

  it("does not ask for each document that is passed by", async () => {
    const view = await setup();
    view.show(makeRow(3));
    view.show(LETTER);
    await settle();
    expect(ids()).toEqual([1, 2]);
  });

  it("asks again after a change elsewhere, but not after its own", async () => {
    const view = await setup();
    view.do((edit) => edit.addTag(TAX));
    await requests[0].ok();
    await settle();
    expect(ids()).toEqual([1]);
    elsewhere(1, { tags: [3, TAX, PAID] });
    act(() => appEvents.emit("documentsChanged", { ids: [2] }));
    expect(ids()).toEqual([1]);
    act(() => appEvents.emit("documentsChanged", { ids: [1, 2] }));
    await view.wasRead(2);
    expect(view.edit().document.tags).toEqual([3, TAX, PAID]);
  });

  it("does not take an answer from before a change elsewhere for the latest", async () => {
    holdReads = true;
    const view = await setup();
    act(() => appEvents.emit("documentsChanged", { ids: [1] }));
    view.do((edit) => edit.addTag(TAX));
    await reads[0].ok();
    expect(requests).toEqual([]);
    elsewhere(1, { tags: [3, PAID] });
    await reads[1].ok();
    expect(requests.map(({ patch }) => patch)).toEqual([{ tags: [3, PAID, TAX] }]);
  });

  it("asks again when the full page is left", async () => {
    const view = await setup();
    view.panel({ covered: true });
    elsewhere(1, { tags: [3, PAID] });
    act(() => appEvents.emit("documentsChanged", { ids: [1] }));
    expect(ids()).toEqual([1]);
    view.panel({ covered: false });
    await view.wasRead(2);
    view.do((edit) => edit.addTag(TAX));
    expect(requests.map(({ patch }) => patch)).toEqual([{ tags: [3, PAID, TAX] }]);
  });

  it("asks again when the list has news of its own", async () => {
    const view = await setup();
    // A reload that brings the same is no news.
    view.show({ ...BILL });
    await settle();
    expect(ids()).toEqual([1]);
    elsewhere(1, { tags: [PAID] });
    view.show({ ...BILL, tags: [PAID] });
    await view.wasRead(2);
    expect(view.edit().document.tags).toEqual([PAID]);
  });

  it("asks again before a change when the panel has been open for a while", async () => {
    const view = await setup();
    elsewhere(1, { tags: [3, PAID] });
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now + 60_000);
    onTestFinished(() => void vi.mocked(Date.now).mockRestore());
    view.do((edit) => edit.addTag(TAX));
    await view.wasRead(2);
    expect(requests.map(({ patch }) => patch)).toEqual([{ tags: [3, PAID, TAX] }]);
  });

  it("tells the list what it did not know, once", async () => {
    elsewhere(1, { tags: [3, PAID] });
    const view = await setup();
    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ id: 1, tags: [3, PAID] }));
    expect(changed.mock.calls).toEqual([[{ ids: [1] }]]);
    view.show({ ...BILL, tags: [3, PAID] });
    await settle();
    expect(changed).toHaveBeenCalledTimes(1);
    expect(ids()).toEqual([1]);
  });

  /** A change elsewhere is announced while the panel is on its way to the document. */
  const announcedBeforeSettling = async (payload: { ids?: number[] }) => {
    const view = await setup(LETTER);
    view.show(BILL);
    elsewhere(1, { tags: [3, PAID] });
    act(() => appEvents.emit("documentsChanged", payload));
    expect(ids()).toEqual([2]);
    await view.wasRead(2);
    expect(view.edit().document.tags).toEqual([3, PAID]);
    return view;
  };

  it("leaves a change that was announced to the list, which is still asking for it", async () => {
    const view = await announcedBeforeSettling({ ids: [1] });
    expect(changed.mock.calls).toEqual([[{ ids: [1] }]]);
    expect(onSaved).not.toHaveBeenCalled();
    // Once the list has it, what comes after that is news again.
    view.show({ ...BILL, tags: [3, PAID] });
    view.show(LETTER);
    await view.wasRead(3);
    elsewhere(1, { tags: [3] });
    view.show({ ...BILL, tags: [3, PAID] });
    await view.wasRead(4);
    expect(changed).toHaveBeenCalledTimes(2);
    expect(onSaved).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 1, tags: [3] }));
  });

  it.each([
    ["leaves it to the list right after the announcement", 0, 1],
    ["tells the list when that was a while ago", 60_000, 2],
  ])("%s, for a document that is opened only then", async (_, later, events) => {
    const view = await setup(LETTER);
    elsewhere(1, { tags: [3, PAID] });
    act(() => appEvents.emit("documentsChanged", { ids: [1] }));
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now + later);
    onTestFinished(() => void vi.mocked(Date.now).mockRestore());
    view.show(BILL);
    await view.wasRead(2);
    expect(view.edit().document.tags).toEqual([3, PAID]);
    expect(changed).toHaveBeenCalledTimes(events);
  });

  it("tells the list its news after a change that may not have been about the document", async () => {
    await announcedBeforeSettling({});
    expect(changed.mock.calls).toEqual([[{}], [{ ids: [1] }]]);
  });

  it("reports a document that is gone", async () => {
    holdReads = true;
    await setup();
    await reads[0].fail(new ApiError(404, "not_found", "Gone"));
    expect(changed.mock.calls).toEqual([[{ ids: [1], deleted: true }]]);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows the row when it cannot be read, and says so only about a change", async () => {
    holdReads = true;
    const view = await setup();
    const down = new ApiError(503, "upstream_unreachable", "x");
    await reads[0].fail(down);
    expect(view.edit().document).toEqual(BILL);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    view.do((edit) => {
      edit.addTag(TAX);
      edit.set("title", "Gas bill");
    });
    await reads[1].fail(down);
    // Never on the row: that is how a tag would be lost.
    expect(requests).toEqual([]);
    expect(view.edit().document).toEqual(BILL);
    expect(await screen.findByText(/^“Water bill” was not changed\./)).toBeInTheDocument();
    // The next one tries again.
    view.do((edit) => edit.addTag(TAX));
    await reads[2].ok();
    expect(requests.map(({ patch }) => patch)).toEqual([{ tags: [3, TAX] }]);
  });
});

it.each([
  ["closed", { open: false }],
  ["behind the full page", { covered: true }],
])("names the document of a refused change when the panel is %s", async (_how, shown) => {
  const view = mount();
  view.do((edit) => edit.set("correspondent", 3));
  await waitFor(() => expect(requests).toHaveLength(1));
  view.panel(shown);
  await requests[0].fail(refused({ correspondent: ["it does not exist."] }));
  expect(await screen.findByText(/^“Water bill” was not changed\. .*it does not exist/)).toBeInTheDocument();
  expect(view.edit().errors).toEqual({});
});

describe("nested tags", () => {
  const [HOME, BANK, MONEY, TAXES, TAX_2025] = [3, 2, 20, 21, 22];
  const open = (...tags: number[]) => setup({ ...BILL, tags }, { ...REFERENCE, tags: NESTED_TAGS });
  const undo = async (view: Awaited<ReturnType<typeof open>>) =>
    view.user.click(await screen.findByRole("button", { name: "Undo" }));

  it("shows the tags above a new one at once, says so, and undoes just that", async () => {
    stored.set(1, { ...BILL, tags: [HOME, MONEY] });
    const view = await open(HOME, MONEY);
    view.do((edit) => edit.addTag(TAX_2025));
    expect(view.edit().document.tags).toEqual([HOME, MONEY, TAXES, TAX_2025]);
    expect(requests[0].patch).toEqual({ tags: [HOME, MONEY, TAXES, TAX_2025] });
    await requests[0].ok();
    expect(await screen.findByText("Tag “Tax 2025” added, with 1 tag above it")).toBeInTheDocument();
    await undo(view);
    // Money was there before.
    expect(requests[1].patch).toEqual({ tags: [HOME, MONEY] });
  });

  it("takes the tags below along that the document has, and brings all of them back", async () => {
    const tags = [MONEY, BANK, HOME, TAXES, TAX_2025];
    stored.set(1, { ...BILL, tags });
    const view = await open(...tags);
    view.do((edit) => edit.removeTag(TAXES));
    expect(requests[0].patch).toEqual({ tags: [MONEY, BANK, HOME] });
    await requests[0].ok();
    expect(await screen.findByText("Tag “Taxes” removed, with 1 tag below it")).toBeInTheDocument();
    await undo(view);
    expect([...requests[1].patch.tags!].sort()).toEqual([...tags].sort());
  });

  it("speaks of the one tag when no other came or went", async () => {
    stored.set(1, { ...BILL, tags: [MONEY] });
    const view = await open(MONEY);
    view.do((edit) => edit.addTag(BANK));
    await requests[0].ok();
    expect(await screen.findByText("Tag “Bank” added")).toBeInTheDocument();
    view.do((edit) => edit.removeTag(BANK));
    await requests[1].ok();
    expect(await screen.findByText("Tag “Bank” removed")).toBeInTheDocument();
  });
});

describe("Analyse again", () => {
  it("adds the one tag to what is stored by now, and Undo takes away exactly that", async () => {
    // Bank (2) is below Money (20).
    const view = await setup({ ...BILL, tags: [3] }, { ...REFERENCE, tags: NESTED_TAGS });
    view.do((edit) => edit.analyseAgain(2));
    expect(requests[0].patch).toEqual({ tags: [3, 20, 2] });
    await requests[0].ok();
    expect(await screen.findByText("Marked to be analysed again")).toBeInTheDocument();
    elsewhere(1, { tags: [3, 20, 2, 1] });
    act(() => appEvents.emit("documentsChanged", { ids: [1] }));
    await view.wasRead(2);
    await view.user.click(screen.getByRole("button", { name: "Undo" }));
    expect(requests[1].patch).toEqual({ tags: [3, 1] });
  });

  it("sends nothing for a document that has the tag, or has lost it again before Undo", async () => {
    const view = await setup();
    view.do((edit) => edit.analyseAgain(3));
    expect(requests).toHaveLength(0);
    view.do((edit) => edit.analyseAgain(2));
    await requests[0].ok();
    // The AI tool was fast.
    elsewhere(1, { tags: [3] });
    act(() => appEvents.emit("documentsChanged", { ids: [1] }));
    await view.wasRead(2);
    await view.user.click(await screen.findByRole("button", { name: "Undo" }));
    expect(requests).toHaveLength(1);
  });
});

describe("Remove from inbox", () => {
  const [INBOX, HOME, PAID, SCANNED, URGENT] = [1, 3, 2, 30, 31];
  const tags = [
    ...REFERENCE.tags,
    makeTag(SCANNED, "Scanned", { parent: INBOX }),
    makeTag(URGENT, "Urgent", { is_inbox_tag: true }),
  ];
  const open = async (...has: number[]) => {
    stored.set(1, { ...BILL, tags: has });
    return setup({ ...BILL, tags: has }, { ...REFERENCE, tags });
  };
  const FLAG = { remove_inbox_tags: true };

  it("sends no tags, and stays on the document if there is no other", async () => {
    const view = await open(HOME, INBOX);
    view.do((edit) => edit.finish());
    expect(view.edit().document.tags).toEqual([HOME]);
    expect(requests.map(({ id, patch }) => [id, patch])).toEqual([[1, FLAG]]);
    elsewhere(1, { tags: [HOME] });
    await requests[0].ok();
    expect(view.edit().document).toMatchObject({ id: 1, tags: [HOME] });
    expect(changed).toHaveBeenCalledWith({ ids: [1] });
    expect(await screen.findByText("Removed from the inbox")).toBeInTheDocument();
  });

  it("puts back with Undo what the request took away, and nothing else", async () => {
    const view = await open(HOME, INBOX, SCANNED, PAID);
    view.do((edit) => edit.finish());
    // Somebody has removed Paid just before.
    elsewhere(1, { tags: [HOME] });
    await requests[0].ok();
    expect(
      await screen.findByText("Removed from the inbox, and with it: Scanned"),
    ).toBeInTheDocument();
    await view.user.click(screen.getByRole("button", { name: "Undo" }));
    expect(requests[1].patch).toEqual({ tags: [HOME, INBOX, SCANNED] });
  });

  it("believes the answer, not what was expected of it", async () => {
    const view = await open(HOME, INBOX, URGENT);
    view.do((edit) => edit.finish());
    expect(view.edit().document.tags).toEqual([HOME]);
    elsewhere(1, { tags: [HOME, URGENT] });
    await requests[0].ok();
    expect(view.edit().document.tags).toEqual([HOME, URGENT]);
    expect(await screen.findByText(/is still in the inbox/)).toBeInTheDocument();
    await view.user.click(screen.getByRole("button", { name: "Undo" }));
    expect(requests[1].patch).toEqual({ tags: [HOME, URGENT, INBOX] });
  });

  it("waits for its turn, and does nothing for a document that is not in the inbox", async () => {
    const view = await open(HOME, INBOX);
    view.do((edit) => {
      edit.addTag(PAID);
      edit.finish();
      edit.finish();
    });
    expect(requests.map(({ patch }) => patch)).toEqual([{ tags: [HOME, INBOX, PAID] }]);
    await requests[0].ok();
    expect(requests.slice(1).map(({ patch }) => patch)).toEqual([FLAG]);
  });

  it("shows the tag again when it fails", async () => {
    const view = await open(HOME, INBOX);
    view.do((edit) => edit.finish());
    await requests[0].fail(new ApiError(403, "permission_denied", "No"));
    expect(view.edit().document.tags).toEqual([HOME, INBOX]);
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(view.edit().finishing).toBe(false);
    expect(onLeftInbox).not.toHaveBeenCalled();
  });

  /** As the page does it: the panel is at the letter once the bill has left the inbox. */
  const goesOn = (view: Awaited<ReturnType<typeof open>>) =>
    onLeftInbox.mockImplementation(() => {
      view.show({ ...LETTER, tags: [INBOX] });
      return true;
    });
  /** The bill is out, and the panel has gone on. */
  const gone = async () => {
    const view = await open(HOME, INBOX);
    stored.set(2, { ...LETTER, tags: [INBOX] });
    goesOn(view);
    view.do((edit) => edit.finish());
    elsewhere(1, { tags: [HOME] });
    await requests[0].ok();
    expect(view.edit().document.id).toBe(2);
    return view;
  };

  it("says when it is on its way, and once when the document is out", async () => {
    const view = await open(HOME, INBOX);
    expect(view.edit().finishing).toBe(false);
    view.do((edit) => edit.finish());
    expect(view.edit().finishing).toBe(true);
    expect(onLeftInbox).not.toHaveBeenCalled();
    elsewhere(1, { tags: [HOME] });
    await requests[0].ok();
    expect(view.edit().finishing).toBe(false);
    expect(onLeftInbox.mock.calls).toEqual([[1]]);
  });

  it("does not lead on from a document that is still in the inbox, nor after another change", async () => {
    const view = await open(HOME, INBOX);
    view.do((edit) => edit.finish());
    await requests[0].ok();
    expect(await screen.findByText(/is still in the inbox/)).toBeInTheDocument();
    view.do((edit) => {
      edit.removeTag(INBOX);
    });
    await requests[1].ok();
    expect(view.edit().document.tags).toEqual([HOME]);
    expect(onLeftInbox).not.toHaveBeenCalled();
  });

  it.each<[string, (view: Awaited<ReturnType<typeof open>>) => void]>([
    ["looks at another document", (view) => view.show(LETTER)],
    ["has closed the panel", (view) => view.panel({ open: false })],
    ["has opened a document over it", (view) => view.panel({ covered: true })],
    ["is changing something else in it", (view) => view.do((edit) => edit.set("title", "Gas bill"))],
  ])("leaves the user alone who %s meanwhile", async (_what, goElsewhere) => {
    const view = await open(HOME, INBOX);
    view.do((edit) => edit.finish());
    goElsewhere(view);
    elsewhere(1, { tags: [HOME] });
    await requests[0].ok();
    expect(changed).toHaveBeenCalledWith({ ids: [1] });
    expect(onLeftInbox).not.toHaveBeenCalled();
  });

  it("leads on too when somebody else was faster", async () => {
    holdReads = true;
    stored.set(1, { ...BILL, tags: [HOME] });
    const view = mount({ ...BILL, tags: [HOME, INBOX] }, { ...REFERENCE, tags });
    await view.wasRead();
    view.do((edit) => edit.finish());
    await reads[0].ok();
    expect(requests).toHaveLength(0);
    expect(onLeftInbox.mock.calls).toEqual([[1]]);
    expect(view.edit().finishing).toBe(false);
  });

  it("keeps its message with Undo when the panel goes on, and says there what Undo did", async () => {
    const view = await gone();
    expect(await screen.findByText("Removed from the inbox")).toBeInTheDocument();
    await view.user.click(screen.getByRole("button", { name: "Undo" }));
    expect(requests[1]).toMatchObject({ id: 1, patch: { tags: [HOME, INBOX] } });
    await requests[1].ok();
    expect(await screen.findByText("Change undone")).toBeInTheDocument();
    expect(view.edit().document.id).toBe(2);
  });

  it("names the document when that Undo fails", async () => {
    const view = await gone();
    await view.user.click(await screen.findByRole("button", { name: "Undo" }));
    await requests[1].fail(new ApiError(403, "permission_denied", "No"));
    expect(await screen.findByText(/Water bill/)).toBeInTheDocument();
  });

  it("takes the offer back at the next edit, whose message goes with its document again", async () => {
    const view = await gone();
    expect(await screen.findByText("Removed from the inbox")).toBeInTheDocument();
    view.do((edit) => edit.set("title", "Reminder"));
    await waitFor(() => expect(screen.queryByText("Removed from the inbox")).not.toBeInTheDocument());
    await waitFor(() => expect(requests).toHaveLength(2));
    await requests[1].ok();
    expect(await screen.findByText("Title changed")).toBeInTheDocument();
    view.show(BILL);
    await waitFor(() => expect(screen.queryByText("Title changed")).not.toBeInTheDocument());
  });
});

it("sends nothing more once the session has ended", async () => {
  const session = new AbortController();
  const view = mount(BILL, REFERENCE, { auth: { sessionSignal: session.signal } });
  await view.wasRead();
  view.do((edit) => {
    edit.set("title", "Gas bill");
    edit.addTag(1);
  });
  session.abort();
  await requests[0].ok();
  expect(requests).toHaveLength(1);
  expect(changed).not.toHaveBeenCalled();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});
