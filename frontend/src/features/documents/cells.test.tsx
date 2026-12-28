import { act, screen, waitFor } from "@testing-library/react";
import type { ICellRendererParams, IHeaderParams } from "ag-grid-community";
import { useState } from "react";
import { setHover } from "@/test/matchMedia";
import { renderWithProviders } from "@/test/render";
import type { DocumentRow } from "@/types";
import type { GroupedRow } from "@/components/grid/rowGrouping";
import { FileTypeCell, FileTypeHeader, TitleCell } from "./cells";
import { PreviewContext } from "./previewContext";
import { makeRow } from "./testRows";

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
