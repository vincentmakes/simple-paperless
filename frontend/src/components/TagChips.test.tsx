import { screen } from "@testing-library/react";
import { makeTag } from "@/test/fixtures";
import { makeReferenceData, renderWithProviders } from "@/test/render";
import TagChip from "./TagChip";
import TagChips from "./TagChips";

const tags = [makeTag(1, "Invoice"), makeTag(2, "Paid"), makeTag(3, "Tax 2026")];

/** Give chips 60px each and the row `width`. */
function layOut(width: number) {
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(60);
  vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(width);
}
afterEach(() => vi.restoreAllMocks());

it("paints the tag's colour under a readable ink", () => {
  renderWithProviders(
    <>
      <TagChip tag={{ name: "Pale", color: "#a6cee3" }} />
      <TagChip tag={{ name: "Deep", color: "#1f3a5f" }} />
    </>,
  );
  expect(screen.getByTitle("Pale")).toHaveStyle({ backgroundColor: "#a6cee3", color: "#000000" });
  expect(screen.getByTitle("Deep")).toHaveStyle({ backgroundColor: "#1f3a5f", color: "#ffffff" });
});

it("offers deletion only when asked to", async () => {
  const onDelete = vi.fn();
  const { user, container } = renderWithProviders(
    <>
      <TagChip tag={{ name: "Fixed", color: "" }} />
      <TagChip tag={{ name: "Loose", color: "" }} onDelete={onDelete} />
    </>,
  );
  const icons = container.querySelectorAll('[data-icon="close"]');
  expect(icons).toHaveLength(1);
  await user.click(icons[0]);
  expect(onDelete).toHaveBeenCalledTimes(1);
});

it("shows every tag when they fit", () => {
  layOut(188);
  renderWithProviders(<TagChips tagIds={[1, 2, 3]} />, { reference: { tags } });
  for (const { name } of tags) expect(screen.getByText(name)).toBeInTheDocument();
  expect(screen.queryByText(/^\+/)).not.toBeInTheDocument();
});

it("collapses the rest into +N that names them", async () => {
  layOut(120);
  const { user } = renderWithProviders(<TagChips tagIds={[1, 2, 3]} />, { reference: { tags } });
  expect(screen.getByText("Invoice")).toBeInTheDocument();
  expect(screen.queryByText("Paid")).not.toBeInTheDocument();
  const more = screen.getByLabelText("2 more tags: Paid, Tax 2026");
  expect(more).toHaveTextContent("+2");
  await user.hover(more);
  expect(await screen.findByRole("tooltip")).toHaveTextContent("Paid, Tax 2026");
});

it("wraps instead when asked to", () => {
  layOut(60);
  renderWithProviders(<TagChips tagIds={[1, 2, 3]} wrap />, { reference: { tags } });
  expect(screen.getByText("Tax 2026")).toBeInTheDocument();
});

it("names an unknown tag, but not while the tags still load", () => {
  const view = renderWithProviders(<TagChips tagIds={[9]} />);
  expect(screen.getByText("Unknown (#9)")).toBeInTheDocument();
  view.unmount();
  renderWithProviders(<TagChips tagIds={[9]} />, {
    referenceData: makeReferenceData({}, { loading: true }),
  });
  expect(screen.queryByText(/Unknown/)).not.toBeInTheDocument();
});
