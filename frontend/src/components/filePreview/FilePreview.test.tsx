import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { useState, type ReactElement } from "react";
import { ApiError } from "@/api/client";
import { setViewportWidth } from "@/test/matchMedia";
import { renderWithProviders } from "@/test/render";
import FilePreview, { type FilePreviewProps } from "./FilePreview";
import { openPdf, releaseCanvas, type PdfFile } from "./pdfjs";
import { UnreadableFileError } from "./unreadableFile";

vi.mock("./pdfjs", () => ({ openPdf: vi.fn(), releaseCanvas: vi.fn() }));

const destroy = vi.fn();
const draw = vi.fn();

function pdf(pageCount: number): PdfFile {
  return { pageCount, page: async () => ({ width: 400, height: 600, draw }) };
}
const answer = (file: Promise<PdfFile>) => vi.mocked(openPdf).mockReturnValueOnce({ file, destroy });

const show = (kind: "pdf" | "image" | "none") =>
  renderWithProviders(<FilePreview kind={kind} url="/p" downloadUrl="/d" title="Bill" />);

let clientSize: { mockRestore: () => void }[];
beforeEach(() => {
  vi.clearAllMocks();
  draw.mockImplementation(async () => document.createElement("canvas"));
  clientSize = [
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(832),
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(900),
  ];
});
afterEach(() => clientSize.forEach((spy) => spy.mockRestore()));

it("offers a download for a type it cannot show", () => {
  show("none");
  expect(screen.getByText("No preview for this file type")).toBeVisible();
  expect(screen.getByRole("link", { name: "Download" })).toHaveAttribute("href", "/d");
  expect(openPdf).not.toHaveBeenCalled();
});

it("shows a skeleton, then the pages near the view at the full width", async () => {
  let resolve!: (file: PdfFile) => void;
  answer(new Promise((r) => (resolve = r)));
  show("pdf");
  expect(await screen.findByRole("status", { name: "Loading preview…" })).toBeVisible();
  await waitFor(() => expect(openPdf).toHaveBeenCalledWith("/p"));
  await act(async () => resolve(pdf(50)));

  expect(await screen.findByText("Page 1 of 50")).toBeVisible();
  // 832 less two gaps of 16, over a page 400 wide.
  expect(screen.getByTestId("preview-zoom")).toHaveTextContent("200%");
  expect(screen.getAllByTestId("preview-page-box").length).toBeLessThan(5);
  await waitFor(() => expect(screen.getByLabelText("Page 1").querySelector("canvas")).not.toBeNull());
});

it("follows the scrolling and frees the pages left behind", async () => {
  answer(Promise.resolve(pdf(50)));
  show("pdf");
  const region = await screen.findByRole("region", { name: "Preview of Bill" });
  await waitFor(() => expect(screen.getByLabelText("Page 1").querySelector("canvas")).not.toBeNull());
  region.scrollTop = 1216 * 20;
  fireEvent.scroll(region);
  expect(await screen.findByText("Page 21 of 50")).toBeVisible();
  expect(screen.queryByLabelText("Page 1")).not.toBeInTheDocument();
  expect(releaseCanvas).toHaveBeenCalled();
});

it("zooms by button and key, and back to the width", async () => {
  answer(Promise.resolve(pdf(2)));
  const { user } = show("pdf");
  const zoom = await screen.findByTestId("preview-zoom");
  expect(screen.getByRole("button", { name: "Fit to width" })).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Zoom in" }));
  expect(zoom).toHaveTextContent("250%");
  screen.getByRole("region").focus();
  await user.keyboard("--");
  expect(zoom).toHaveTextContent("175%");
  await user.click(screen.getByRole("button", { name: "Fit to width" }));
  expect(zoom).toHaveTextContent("200%");
});

it("says that loading failed and tries again", async () => {
  answer(Promise.reject(new ApiError(502, "paperless_unreachable", "x")));
  const { user } = show("pdf");
  expect(await screen.findByText("The Paperless-ngx server is not answering.")).toBeVisible();
  answer(Promise.resolve(pdf(3)));
  await user.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("Page 1 of 3")).toBeVisible();
  expect(destroy).toHaveBeenCalledTimes(1);
});

it("explains a protected PDF and still offers the file", async () => {
  answer(Promise.reject(new UnreadableFileError("password")));
  show("pdf");
  expect(await screen.findByText(/protected with a password/)).toBeVisible();
  expect(screen.getByRole("link", { name: "Download" })).toHaveAttribute("href", "/d");
});

it("says when a single page cannot be drawn", async () => {
  draw.mockRejectedValue(new Error("bad page"));
  answer(Promise.resolve(pdf(1)));
  show("pdf");
  expect(await screen.findByText("Page 1 could not be shown.")).toBeVisible();
});

it("destroys the document when it is closed", async () => {
  answer(Promise.resolve(pdf(1)));
  const { unmount } = show("pdf");
  await screen.findByText("Page 1 of 1");
  unmount();
  expect(destroy).toHaveBeenCalledTimes(1);
  expect(draw.mock.calls.every(([, signal]) => (signal as AbortSignal).aborted)).toBe(true);
});

it("shows an image with the same zoom, without page numbers", async () => {
  show("image");
  fireEvent.load(await screen.findByTestId("preview-probe"));
  expect(await screen.findByRole("img", { name: "Bill" })).toHaveAttribute("src", "/p");
  expect(screen.getByRole("button", { name: "Zoom in" })).toBeInTheDocument();
  expect(screen.queryByTestId("preview-page")).not.toBeInTheDocument();
});

it("recovers from an image that did not load", async () => {
  const { user } = show("image");
  fireEvent.error(await screen.findByTestId("preview-probe"));
  expect(await screen.findByText("The preview could not be loaded")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Try again" }));
  expect(screen.getByTestId("preview-probe")).toBeInTheDocument();
});

describe("turning the file", () => {
  const onRotate = vi.fn(async () => true);
  const file = (props: Partial<FilePreviewProps> = {}) => (
    <FilePreview
      kind="pdf"
      url="/p?v=1"
      downloadUrl="/d"
      title="Bill"
      rotation={{ busy: null, onRotate }}
      {...props}
    />
  );
  const button = (name: string) => screen.getByRole("button", { name });
  /** `rerender` would take the router's page away with it. */
  function mount(first: ReactElement) {
    let show!: (ui: ReactElement) => void;
    function Host() {
      const [ui, set] = useState(first);
      show = set;
      return ui;
    }
    return { ...renderWithProviders(<Host />), show: (ui: ReactElement) => act(() => show(ui)) };
  }

  it("is offered only where it is possible", async () => {
    answer(Promise.resolve(pdf(1)));
    renderWithProviders(file({ rotation: undefined }));
    expect(await screen.findByRole("button", { name: "Zoom in" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Rotate/ })).not.toBeInTheDocument();
  });

  it("goes a quarter to either side", async () => {
    answer(Promise.resolve(pdf(1)));
    const { user } = renderWithProviders(file());
    await user.click(await screen.findByRole("button", { name: "Rotate left" }));
    await user.click(button("Rotate right"));
    expect(onRotate.mock.calls).toEqual([[270], [90]]);
  });

  it("is busy without losing the focus, and gives it to the toolbar of the turned file", async () => {
    answer(Promise.resolve(pdf(1)));
    const { user, show } = mount(file());
    await user.click(await screen.findByRole("button", { name: "Rotate right" }));
    show(file({ rotation: { busy: 90, onRotate } }));
    // Only the one that was pressed turns.
    for (const [name, turns] of [["Rotate left", false], ["Rotate right", true]] as const) {
      expect(button(name)).toHaveAttribute("aria-busy", String(turns));
      expect(within(button(name)).queryByRole("progressbar") !== null).toBe(turns);
      // Said to be out of use, but not disabled: that would drop the focus.
      expect(button(name)).toHaveAttribute("aria-disabled", "true");
      expect(button(name)).toBeEnabled();
    }
    expect(button("Rotate right")).toHaveFocus();
    await user.click(button("Rotate right"));
    fireEvent.click(button("Rotate left"));
    expect(onRotate).toHaveBeenCalledTimes(1);

    answer(Promise.resolve(pdf(1)));
    show(file({ url: "/p?v=2" }));
    await waitFor(() => expect(openPdf).toHaveBeenLastCalledWith("/p?v=2"));
    expect(await screen.findByRole("button", { name: "Rotate right" })).toHaveFocus();
  });

  it("does not take the focus from where the user has gone", async () => {
    const both = (url: string) => (
      <>
        <input aria-label="elsewhere" />
        {file({ url })}
      </>
    );
    answer(Promise.resolve(pdf(1)));
    const { user, show } = mount(both("/p?v=1"));
    await user.click(await screen.findByRole("button", { name: "Rotate left" }));
    await user.click(screen.getByLabelText("elsewhere"));
    answer(Promise.resolve(pdf(1)));
    show(both("/p?v=2"));
    await waitFor(() => expect(openPdf).toHaveBeenLastCalledWith("/p?v=2"));
    expect(await screen.findByRole("button", { name: "Rotate left" })).toBeInTheDocument();
    expect(screen.getByLabelText("elsewhere")).toHaveFocus();
  });

  it.each<[string, () => Partial<FilePreviewProps>]>([
    ["it was refused", () => (onRotate.mockResolvedValueOnce(false), {})],
    ["a file without these buttons came in between", () => ({ rotation: undefined })],
  ])("leaves the focus alone later on if %s", async (_, next) => {
    answer(Promise.resolve(pdf(1)));
    const between = next();
    const { user, show } = mount(file());
    await user.click(await screen.findByRole("button", { name: "Rotate left" }));
    show(file(between));
    answer(Promise.resolve(pdf(1)));
    show(file({ url: "/p?v=2" }));
    await waitFor(() => expect(openPdf).toHaveBeenLastCalledWith("/p?v=2"));
    expect(await screen.findByRole("button", { name: "Rotate left" })).toBeInTheDocument();
    expect(document.body).toHaveFocus();
  });

  it("makes room for its buttons on a phone", async () => {
    setViewportWidth(390);
    answer(Promise.resolve(pdf(12)));
    renderWithProviders(file());
    expect(await screen.findByText("1 / 12")).toBeInTheDocument();
    expect(screen.queryByTestId("preview-zoom")).not.toBeInTheDocument();
  });
});
