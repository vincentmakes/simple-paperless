import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import type { ICellRendererParams, IHeaderParams } from "ag-grid-community";
import { useState } from "react";
import { setHover } from "@/test/matchMedia";
import { renderWithProviders } from "@/test/render";
import type { DocumentRow } from "@/types";
import type { GroupedRow } from "@/components/grid/rowGrouping";
import { FileTypeCell, FileTypeHeader, InboxCell, InboxHeader, TitleCell } from "./cells";
import { PreviewContext } from "./previewContext";
import { RowActionsContext } from "./rowActionsContext";
import { makeRow, REFERENCE } from "./testRows";

const toggled = vi.fn();
const cell = (id: number) => (
  <TitleCell {...({ data: makeRow(id) } as ICellRendererParams<DocumentRow>)} />
);

const nested = (id: number, __level?: number) => {
  const data: GroupedRow<DocumentRow> = { ...makeRow(id), __level };
  return <TitleCell {...({ data } as ICellRendererParams<DocumentRow>)} />;
};

function Cells() {
  const [shownId, setShownId] = useState<number | null>(null);
  const toggle = (row: DocumentRow) => {
    toggled(row.id);
    setShownId((id) => (id === row.id ? null : row.id));
  };
  return (
    <PreviewContext.Provider value={{ shownId, toggle }}>
      {cell(1)}
      {cell(2)}
    </PreviewContext.Provider>
  );
}

it("has an eye that is pressed while its document is shown", async () => {
  const { user } = renderWithProviders(<Cells />);
  const [first, second] = screen.getAllByRole("button", { name: "Preview" });
  expect(first).toHaveAttribute("aria-pressed", "false");
  await user.click(first);
  expect(toggled).toHaveBeenLastCalledWith(1);
  expect(first).toHaveAttribute("aria-pressed", "true");
  await user.click(second);
  expect(first).toHaveAttribute("aria-pressed", "false");
  expect(second).toHaveAttribute("aria-pressed", "true");
  await user.click(second);
  expect(second).toHaveAttribute("aria-pressed", "false");
});

it("shows the title without a picture of the file type, which has a column of its own", () => {
  renderWithProviders(
    <>
      {cell(1)}
      <FileTypeHeader {...({ displayName: "File type" } as IHeaderParams<DocumentRow>)} />
      <FileTypeCell
        {...({ value: "image/png", valueFormatted: "PNG image" } as ICellRendererParams<DocumentRow>)}
      />
    </>,
  );
  expect(screen.getAllByRole("img").map((img) => img.getAttribute("aria-label"))).toEqual([
    "File type",
    "PNG image",
  ]);
});

it("says its name to the keyboard, and to the mouse only while a preview keeps the thumbnail away", async () => {
  setHover(true);
  const { user } = renderWithProviders(<Cells />);
  const [first, second] = screen.getAllByRole("button", { name: "Preview" });
  await user.hover(first);
  // The tooltip comes after 100 ms.
  await act(() => new Promise((resolve) => setTimeout(resolve, 300)));
  expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  await user.unhover(first);

  await user.tab();
  expect(first).toHaveFocus();
  expect(await screen.findByRole("tooltip")).toHaveTextContent("Preview");
  // The thumbnail is about to come, and one of the two is enough.
  await user.hover(first);
  await waitFor(() => expect(screen.queryByRole("tooltip")).not.toBeInTheDocument());

  await user.click(first);
  await user.hover(second);
  expect(await screen.findByRole("tooltip")).toHaveTextContent("Preview");
  await user.unhover(second);
  await waitFor(() => expect(screen.queryByRole("tooltip")).not.toBeInTheDocument());
});

it("says its name to a mouse on a touch screen, where no thumbnail comes", async () => {
  setHover(false);
  const { user } = renderWithProviders(<Cells />);
  const [first] = screen.getAllByRole("button", { name: "Preview" });
  await user.hover(first);
  expect(await screen.findByRole("tooltip")).toHaveTextContent("Preview");
});

it("writes the type of the file beside its icon, for a column that is wide enough", () => {
  renderWithProviders(
    <FileTypeCell
      {...({ value: "image/png", valueFormatted: "PNG image" } as ICellRendererParams<DocumentRow>)}
    />,
  );
  expect(screen.getByRole("img", { name: "PNG image" })).toHaveTextContent("PNG image");
});

it("moves a title in by one step more than the header of its folder", () => {
  renderWithProviders(<>{[undefined, 0, 2, 4, 7].map((level, i) => <div key={i}>{nested(i, level)}</div>)}</>);
  const indentOf = (id: number) => {
    const spacer = screen.getByText(`Document ${id}`).parentElement!.querySelector("[data-testid=indent]");
    return spacer && getComputedStyle(spacer).width;
  };
  // Not grouped, or in flat groups: none at all. Below the fifth level nothing moves in any more.
  expect([0, 1, 2, 3, 4].map(indentOf)).toEqual([null, "20px", "60px", "100px", "100px"]);
});

describe("the button in a list of the inbox", () => {
  const INBOX = 1;
  const removeFromInbox = vi.fn();
  const onButtonGone = vi.fn();
  beforeEach(() => vi.clearAllMocks());
  const NAME = { name: "Remove from inbox" };

  function show(overrides: Partial<DocumentRow> = {}, pending: number[] = []) {
    const data = makeRow(7, { tags: [INBOX, 3], ...overrides });
    const view = renderWithProviders(
      <RowActionsContext.Provider value={{ removeFromInbox, pending: new Set(pending), onButtonGone }}>
        <InboxCell {...({ data } as ICellRendererParams<DocumentRow>)} />
      </RowActionsContext.Provider>,
      { reference: REFERENCE },
    );
    return { ...view, data };
  }

  it("has its name in the header too", () => {
    renderWithProviders(<InboxHeader {...({ displayName: "Remove from inbox" } as IHeaderParams<DocumentRow>)} />);
    expect(screen.getByRole("img", NAME)).toBeInTheDocument();
  });

  it("shows the tray with an arrow out, not a tick, which would mean selected", () => {
    show();
    const button = screen.getByRole("button", NAME);
    expect(button.querySelector('[data-icon="outbox"]')).toBeInTheDocument();
    expect(button.querySelector('[data-icon="check"]')).not.toBeInTheDocument();
  });

  it("is a button with a name, and not a toggle: that would mark its row as the one in the preview", async () => {
    const { user, data } = show();
    const button = screen.getByRole("button", NAME);
    expect(button).not.toHaveAttribute("aria-pressed");
    expect(button).toHaveAttribute("aria-busy", "false");
    await user.click(button);
    expect(removeFromInbox).toHaveBeenLastCalledWith(data, false);
    await user.keyboard("{Enter}");
    expect(removeFromInbox).toHaveBeenLastCalledWith(data, true);
    expect(removeFromInbox).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["is not in the inbox", { tags: [3] }],
    ["may not be changed", { user_can_change: false }],
  ])("is missing for a document that %s", (_, overrides) => {
    show(overrides);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("shows that its document is on its way, and does nothing more meanwhile", async () => {
    const { user } = show({}, [7]);
    const button = screen.getByRole("button", NAME);
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button.querySelector("[role=progressbar]")).toBeInTheDocument();
    await user.click(button);
    expect(removeFromInbox).not.toHaveBeenCalled();
    // Still able to hold the focus.
    expect(button).toHaveFocus();
  });

  it("does not take a held Enter for one press after the other", () => {
    show();
    const button = screen.getByRole("button", NAME);
    expect(fireEvent.keyDown(button, { key: "Enter" })).toBe(true);
    expect(fireEvent.keyDown(button, { key: "Enter", repeat: true })).toBe(false);
  });

  it("says when it leaves", () => {
    const { unmount, data } = show();
    expect(onButtonGone).not.toHaveBeenCalled();
    unmount();
    expect(onButtonGone).toHaveBeenCalledExactlyOnceWith(data);
  });
});
