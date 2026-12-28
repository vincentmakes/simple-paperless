import { screen } from "@testing-library/react";
import type { ICellRendererParams } from "ag-grid-community";
import { useState } from "react";
import { renderWithProviders } from "@/test/render";
import type { DocumentRow } from "@/types";
import { TitleCell } from "./cells";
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
