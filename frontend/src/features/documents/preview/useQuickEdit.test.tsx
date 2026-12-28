import { act, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { api, ApiError } from "@/api/client";
import { appEvents } from "@/lib/appEvents";
import { renderWithProviders } from "@/test/render";
import type { DocumentPatch, DocumentRow } from "@/types";
import { makeRow, REFERENCE } from "../testRows";
import { useQuickEdit, type QuickEdit } from "./useQuickEdit";

vi.mock("@/api/client", async (original) => (await import("@/test/apiMock")).mockClient(original));

const BILL = makeRow(1, { title: "Water bill", correspondent: 4, storage_path: 99, tags: [3] });
const LETTER = makeRow(2, { title: "Letter" });

/** The gateway: answers only when told to, from what it has stored by then. */
let stored: Map<number, DocumentRow>;
let requests: { id: number; patch: DocumentPatch; ok: () => Promise<void>; fail: (err: unknown) => Promise<void> }[];
const changed = vi.fn();
const onSaved = vi.fn();
let clock = 0;

beforeEach(() => {
  vi.clearAllMocks();
  requests = [];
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

function setup(first: DocumentRow = BILL) {
  let edit!: QuickEdit;
  let show!: (row: DocumentRow) => void;
  function Host() {
    const [row, setRow] = useState(first);
    show = setRow;
    edit = useQuickEdit(row, onSaved)!;
    return null;
  }
  const off = appEvents.on("documentsChanged", changed);
  onTestFinished(off);
  const view = renderWithProviders(<Host />, { reference: REFERENCE });
  return {
    ...view,
    edit: () => edit,
    do: (action: (edit: QuickEdit) => void) => act(() => action(edit)),
    show: (row: DocumentRow) => act(() => show(row)),
  };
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
  const view = setup();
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

it("sends nothing when nothing changed", () => {
  const view = setup();
  view.do((edit) => {
    expect(edit.set("title", " Water bill ")).toBe(true);
    edit.set("correspondent", 4);
    edit.set("storage_path", 99);
    edit.addTag(3);
    edit.removeTag(2);
  });
  expect(requests).toEqual([]);
});

it("refuses an empty title and date by itself", () => {
  const view = setup();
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
  const view = setup();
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
  const view = setup();
  view.do((edit) => edit.set("correspondent", 3));
  await requests[0].fail(new ApiError(403, "permission_denied", "No"));
  expect(await screen.findByRole("alert")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
  expect(view.edit().document.correspondent).toBe(4);
});

it("undoes a change with a request of the same kind, once", async () => {
  const view = setup();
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
  const view = setup();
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
  const view = setup();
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
  const view = setup();
  view.do((edit) => {
    edit.addTag(1);
    edit.removeTag(3);
  });
  await requests[0].fail(new ApiError(503, "upstream_unreachable", "x"));
  expect(requests[1].patch).toEqual({ tags: [] });
  expect(view.edit().document.tags).toEqual([]);
});

it("does not let a late answer overwrite a newer value", async () => {
  const view = setup();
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
  view.show({ ...BILL, title: "Third", modified: "2031-01-01T00:00:00Z" });
  expect(view.edit().document.title).toBe("Third");
});

it("leaves a storage path alone that the user cannot see", async () => {
  const view = setup();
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
    const view = setup();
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
    const view = setup();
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
    const view = setup();
    view.do((edit) => edit.addTag(1));
    await requests[0].ok();
    await screen.findByRole("button", { name: "Undo" });
    view.show(LETTER);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument());
  });

  it("does not wait for the other document", () => {
    const view = setup();
    view.do((edit) => edit.addTag(1));
    view.show(LETTER);
    view.do((edit) => edit.addTag(2));
    expect(requests.map(({ id, patch }) => [id, patch])).toEqual([
      [1, { tags: [3, 1] }],
      [2, { tags: [2] }],
    ]);
  });

  it("keeps a late change with the document it was made for", () => {
    const view = setup();
    const { addTag } = view.edit();
    view.show(LETTER);
    view.do(() => addTag(1));
    expect(requests.map(({ id }) => id)).toEqual([1]);
  });
});
