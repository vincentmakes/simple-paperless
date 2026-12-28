import { screen } from "@testing-library/react";
import type { ICellRendererParams, IHeaderParams } from "ag-grid-community";
import { useState } from "react";
import { renderWithProviders } from "@/test/render";
import type { DocumentRow } from "@/types";
import { FileTypeCell, FileTypeHeader, TitleCell } from "./cells";
import { PreviewContext } from "./previewContext";
import { makeRow } from "./testRows";

const toggled = vi.fn();
const cell = (id: number) => (
  <TitleCell {...({ data: makeRow(id) } as ICellRendererParams<DocumentRow>)} />
);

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
