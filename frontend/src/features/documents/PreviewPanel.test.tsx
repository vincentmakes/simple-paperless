import { act, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import type { FilePreviewProps } from "@/components/filePreview/FilePreview";
import { renderWithProviders } from "@/test/render";
import type { DocumentRow } from "@/types";
import PreviewPanel, { type PreviewPanelProps } from "./PreviewPanel";
import { makeRow, REFERENCE } from "./testRows";

const files = vi.hoisted(() => ({ shown: [] as string[] }));
vi.mock("@/components/filePreview/FilePreview", () => ({
  default: ({ kind, url, downloadUrl, title }: FilePreviewProps) => {
    files.shown.push(url);
    return <p data-testid="file">{[kind, url, downloadUrl, title].join(" ")}</p>;
  },
}));

const BILL = makeRow(1, { title: "Water bill", correspondent: 4, tags: [3, 1] });

const actions = { onPrevious: vi.fn(), onNext: vi.fn(), onOpen: vi.fn(), onClose: vi.fn() };
beforeEach(() => {
  vi.clearAllMocks();
  files.shown = [];
});

function setup(props: Partial<PreviewPanelProps> = {}) {
  let setRow!: (row: DocumentRow | null) => void;
  function Host() {
    const [row, set] = useState<DocumentRow | null>(BILL);
    setRow = set;
    return <PreviewPanel {...actions} {...props} row={row} />;
  }
  const view = renderWithProviders(<Host />, { reference: REFERENCE });
  return { ...view, setRow: (row: DocumentRow | null) => setRow(row) };
}
const panel = () => screen.getByRole("complementary", { name: "Document preview" });

it("says what the list knows, and shows the file", () => {
  setup();
  expect(within(panel()).getByRole("heading", { name: "Water bill" })).toBeInTheDocument();
  expect(panel()).toHaveTextContent("Aqua Water · Jan 15, 2026");
  // Inbox first, as everywhere.
  expect(panel()).toHaveTextContent(/Inbox.*Home/);
  expect(screen.getByTestId("file")).toHaveTextContent(
    "pdf /api/v1/documents/1/preview /api/v1/documents/1/download Water bill",
  );
});

it("has a button for each way on", async () => {
  const { user } = setup();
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

it("stops at the first and the last row", () => {
  setup({ onPrevious: undefined, onNext: undefined });
  expect(screen.getByRole("button", { name: "Previous document" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Next document" })).toBeDisabled();
});

it("names each document at once, but fetches only the one you stay on", async () => {
  const { setRow } = setup();
  for (const id of [2, 3, 4]) {
    act(() => setRow(makeRow(id)));
    expect(await screen.findByRole("heading", { name: `Document ${id}` })).toBeInTheDocument();
    expect(screen.queryByTestId("file")).not.toBeInTheDocument();
  }
  expect(await screen.findByText(/documents\/4\/preview/)).toBeInTheDocument();
  expect([...new Set(files.shown)]).toEqual([
    "/api/v1/documents/1/preview",
    "/api/v1/documents/4/preview",
  ]);
});

it("is out of reach while something covers the window, and keeps its file", () => {
  setup({ covered: true });
  expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
  expect(screen.getByTestId("file")).not.toBeVisible();
  expect(screen.getByTestId("file").closest("[inert]")).not.toBeNull();
});

it("is not part of the page around it", () => {
  const { container } = setup();
  expect(container).not.toContainElement(panel());
  // The list beside it stays in use, so nothing may be hidden for it.
  expect(container.closest("[aria-hidden]")).toBeNull();
});

it("is gone after it closed", async () => {
  const { setRow } = setup();
  act(() => setRow(null));
  await waitFor(() => expect(screen.queryByRole("complementary")).not.toBeInTheDocument());
});

it("names the storage path, also a hidden one", () => {
  const { setRow } = setup();
  expect(panel()).not.toHaveTextContent("Finance/Bank");
  act(() => setRow(makeRow(2, { storage_path: 11 })));
  expect(panel()).toHaveTextContent("Jan 15, 2026 · Finance/Bank");
  act(() => setRow(makeRow(3, { storage_path: 99 })));
  expect(panel()).toHaveTextContent("Jan 15, 2026 · Not visible to you");
});
