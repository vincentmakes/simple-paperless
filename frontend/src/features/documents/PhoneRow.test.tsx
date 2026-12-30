import { act } from "@testing-library/react";
import { createSelectionStore } from "@/components/grid/selection";
import { renderWithProviders } from "@/test/render";
import { PhoneListContext } from "./phoneListContext";
import PhoneRow from "./PhoneRow";
import { makeRow, REFERENCE } from "./testRows";

function show(selecting: boolean) {
  const selection = createSelectionStore();
  const { container } = renderWithProviders(
    <PhoneListContext.Provider value={{ selecting, selection, startSelecting: () => {} }}>
      <PhoneRow {...({ data: makeRow(1, { file_version: 8 }) } as Parameters<typeof PhoneRow>[0])} />
    </PhoneListContext.Provider>,
    { reference: REFERENCE },
  );
  const image = container.querySelector("img")!;
  // Decoration: the row itself tells screen readers whether it is selected.
  return { selection, image, mark: () => image.nextElementSibling?.firstElementChild ?? null };
}

it("marks a selected document with a round check, where the empty ring was", () => {
  const { selection, image, mark } = show(true);
  const look = () => {
    const { width, height, borderRadius, backgroundColor } = getComputedStyle(mark()!);
    return { size: [width, height, borderRadius], fill: backgroundColor };
  };
  const empty = look();
  expect(empty.size).toEqual(["22px", "22px", "999px"]);
  expect(mark()!.querySelector("svg")).toBeNull();

  act(() => selection.toggle([1], true));
  expect(mark()!.querySelector('[data-icon="check"]')).toBeInTheDocument();
  expect(look().size).toEqual(empty.size);
  expect(look().fill).not.toBe(empty.fill);
  // Only the circle is filled: the page stays visible around it.
  expect(getComputedStyle(image.nextElementSibling!).backgroundColor).toMatch(/^$|^rgba\(0, 0, 0, 0\)$|^transparent$/);
});

it("has no mark while nothing is being selected", () => {
  expect(show(false).mark()).toBeNull();
});

it("shows the thumbnail of the version that the document has", () => {
  expect(show(false).image).toHaveAttribute("src", "/api/v1/documents/1/thumb?v=8");
});
