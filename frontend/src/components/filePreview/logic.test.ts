import { ApiError } from "@/api/client";
import { anchorAt, layoutPages, offsetOf, pageAt, pageWindow } from "./pageLayout";
import { toPreviewError } from "./pdfjs";
import { previewKind } from "./previewKind";
import { UnreadableFileError } from "./unreadableFile";
import { backingRatio, clampScale, fitScale, stepScale, zoomLimits } from "./zoom";

vi.mock("pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker&url", () => ({ default: "worker.js" }));

describe("previewKind", () => {
  const file = (mime_type: string | null, original_file_name = "x", archived: string | null = null) =>
    previewKind({ mime_type, original_file_name, archived_file_name: archived });

  it("shows the archived PDF whatever the original is", () => {
    expect(file("image/jpeg", "a.jpg", "a.pdf")).toBe("pdf");
    expect(file("application/msword", "a.doc", "a.pdf")).toBe("pdf");
  });
  it("tells the original's type, by its name if the server does not know", () => {
    expect(file("application/pdf")).toBe("pdf");
    expect(file("image/png")).toBe("image");
    expect(file("image/tiff")).toBe("none");
    expect(file("text/plain")).toBe("none");
    expect(file(null, "scan.PDF")).toBe("pdf");
    expect(file(null, "photo.jpeg")).toBe("image");
    expect(file(null, "unknown")).toBe("none");
  });
});

describe("zoom", () => {
  const limits = zoomLimits(0.8);

  it("fits the page to the room, up to a readable width", () => {
    expect(fitScale(400, 800)).toBe(0.5);
    expect(fitScale(3000, 1000)).toBe(1.1);
    expect(fitScale(0, 800)).toBe(1);
  });
  it("moves to the next stop in either direction", () => {
    expect(stepScale(1.28, 1, limits)).toBe(1.5);
    expect(stepScale(1.28, -1, limits)).toBe(1);
    expect(stepScale(1, 1, limits)).toBe(1.25);
  });
  it("stops at the limits, which always include the fitting scale", () => {
    expect(stepScale(5, 1, limits)).toBe(5);
    expect(stepScale(0.25, -1, limits)).toBe(0.25);
    expect(zoomLimits(0.1).min).toBe(0.1);
    expect(clampScale(9, limits)).toBe(5);
  });
  it("draws at the screen's density until a canvas would be too large", () => {
    expect(backingRatio(400, 600, 2)).toBe(2);
    expect(backingRatio(400, 600, 4)).toBe(2.5);
    const ratio = backingRatio(4000, 6000, 2);
    expect(4000 * ratio * 6000 * ratio).toBeLessThanOrEqual(16_000_001);
  });
});

describe("page layout", () => {
  const sizes = Array.from({ length: 200 }, () => ({ width: 100, height: 200 }));
  const layout = layoutPages(sizes, 1, 10);

  it("stacks the pages with gaps", () => {
    expect(layout.pages[0].top).toBe(10);
    expect(layout.pages[1].top).toBe(220);
    expect(layout.height).toBe(200 * 210 + 10);
    expect(layoutPages([{ width: 100, height: 50 }, { width: 300, height: 50 }], 2, 0).width).toBe(600);
  });
  it("finds the page at a height", () => {
    expect(pageAt(layout, -50)).toBe(0);
    expect(pageAt(layout, 219)).toBe(0);
    expect(pageAt(layout, 220)).toBe(1);
    expect(pageAt(layout, 1e9)).toBe(199);
  });
  it("draws only what is near the view, however long the document", () => {
    expect(pageWindow(layout, 0, 400)).toEqual({ current: 0, first: 0, last: 3 });
    const middle = pageWindow(layout, 21_000, 400);
    expect(middle.current).toBe(100);
    expect(middle.first).toBe(98);
    expect(middle.last).toBe(103);
  });
  it("counts the last page as read at the very end", () => {
    expect(pageWindow(layout, layout.height - 400, 400).current).toBe(199);
  });
  it("keeps a place across a change of scale", () => {
    const zoomed = layoutPages(sizes, 2, 10);
    const anchor = anchorAt(layout, layout.pages[7].top + 50);
    expect(anchor).toEqual({ page: 7, fraction: 0.25 });
    expect(offsetOf(zoomed, anchor)).toBe(zoomed.pages[7].top + 100);
  });
});

describe("toPreviewError", () => {
  const named = (name: string, extra = {}) => Object.assign(new Error("x"), { name }, extra);

  it("turns pdf.js errors into ones the app has words for", () => {
    const missing = toPreviewError(named("ResponseException", { status: 404 }));
    expect(missing).toBeInstanceOf(ApiError);
    expect((missing as ApiError).code).toBe("not_found");
    expect(toPreviewError(named("PasswordException"))).toMatchObject({ reason: "password" });
    expect(toPreviewError(named("InvalidPDFException"))).toBeInstanceOf(UnreadableFileError);
    expect(toPreviewError(new TypeError("Failed to fetch"))).toMatchObject({ code: "network_error" });
  });
});
