/**
 * The one place pdf.js is loaded and configured, so that it stays inside the
 * app's Content-Security-Policy (this origin only, no WebAssembly, no eval):
 *
 *  - the worker is a file of the build, never a `blob:`;
 *  - `useWasm: false` picks the plain JavaScript image decoders;
 *  - those, the character maps and the fonts come from the `pdfjsAssets`
 *    plugin in `vite.config.ts`, under a path carrying the pdf.js version.
 *
 * Pages are only drawn to a canvas: no links, forms or scripts of a PDF run.
 * The `legacy` build carries the polyfills that browsers a year old need.
 */
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker&url";
import { ApiError, isAbortError } from "@/api/client";
import type { PageSize } from "./pageLayout";
import { UnreadableFileError } from "./unreadableFile";
import { backingRatio } from "./zoom";

/** PDF sizes are in points, 72 to an inch; a CSS inch has 96 pixels. */
const CSS_PER_POINT = 96 / 72;
/** Files up to twice this size arrive in one piece. */
const RANGE_CHUNK_BYTES = 256 * 1024;

export interface PdfPage extends PageSize {
  /** Draw onto a new canvas. Rejects with an `AbortError` when `signal` aborts. */
  draw: (scale: number, signal: AbortSignal) => Promise<HTMLCanvasElement>;
}

export interface PdfFile {
  pageCount: number;
  /** `index` counts from 0. */
  page: (index: number) => Promise<PdfPage>;
}

export interface PdfLoading {
  file: Promise<PdfFile>;
  /** Stop loading and drawing, and free the document and its worker. */
  destroy: () => void;
}

const CODE_BY_STATUS: Record<number, string> = {
  0: "network_error",
  401: "not_authenticated",
  403: "permission_denied",
  404: "not_found",
  502: "paperless_unreachable",
};

/** pdf.js errors, told apart by name: its classes live in the lazy chunk. */
export function toPreviewError(err: unknown): Error {
  const { name, status, message } = (err ?? {}) as Partial<Error> & { status?: number };
  if (name === "PasswordException") return new UnreadableFileError("password");
  if (name === "ResponseException") {
    const code = CODE_BY_STATUS[status ?? 0] ?? "http_error";
    return new ApiError(status ?? 0, code, `HTTP ${status}`);
  }
  if (name === "InvalidPDFException" || name === "FormatError") {
    return new UnreadableFileError("damaged");
  }
  // What `fetch` rejects with when nothing answered, by itself or passed on by the worker.
  if (name === "TypeError" || /failed to fetch|load failed|networkerror/i.test(message ?? "")) {
    return new ApiError(0, "network_error", String(err));
  }
  return err instanceof Error ? err : new Error(String(err));
}

/** Free a canvas now: iOS counts it against the page until garbage collection. */
export function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

/** Open a PDF by its address. Only the parts of a large file that are looked at are loaded. */
export function openPdf(url: string): PdfLoading {
  let destroyed = false;
  let destroyTask = () => {};

  const open = async (): Promise<PdfFile> => {
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    if (destroyed) throw new DOMException("The preview was closed", "AbortError");
    pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
    const base = `${import.meta.env.BASE_URL}assets/pdfjs/${pdfjs.version}/`;
    const task = pdfjs.getDocument({
      url: new URL(url, window.location.href).href,
      rangeChunkSize: RANGE_CHUNK_BYTES,
      disableStream: true,
      disableAutoFetch: true,
      cMapUrl: `${base}cmaps/`,
      standardFontDataUrl: `${base}standard_fonts/`,
      wasmUrl: `${base}wasm/`,
      useWasm: false,
      disableWorkerRendering: true,
    });
    destroyTask = () => void task.destroy();
    const pdf = await task.promise;

    const page = async (index: number): Promise<PdfPage> => {
      const proxy = await pdf.getPage(index + 1);
      const { width, height } = proxy.getViewport({ scale: CSS_PER_POINT });
      return {
        width,
        height,
        draw: async (scale, signal) => {
          signal.throwIfAborted();
          const ratio = backingRatio(width * scale, height * scale, window.devicePixelRatio);
          const viewport = proxy.getViewport({ scale: CSS_PER_POINT * scale * ratio });
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.floor(viewport.width));
          canvas.height = Math.max(1, Math.floor(viewport.height));
          const render = proxy.render({ canvas, viewport });
          const cancel = () => render.cancel();
          signal.addEventListener("abort", cancel);
          try {
            await render.promise;
            signal.throwIfAborted();
            return canvas;
          } catch (err) {
            releaseCanvas(canvas);
            signal.throwIfAborted();
            throw err;
          } finally {
            signal.removeEventListener("abort", cancel);
          }
        },
      };
    };
    return { pageCount: pdf.numPages, page };
  };

  return {
    file: open().catch((err) => {
      throw isAbortError(err) ? err : toPreviewError(err);
    }),
    destroy: () => {
      destroyed = true;
      destroyTask();
    },
  };
}
