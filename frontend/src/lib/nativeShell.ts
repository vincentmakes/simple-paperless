/**
 * The native app around the web client, and the one place that knows about it. The apps for iPhone,
 * iPad and Mac show this client in a web view and answer its requests themselves. What only the
 * device can do is asked for through a WebKit message handler, which answers with a promise. In a
 * browser there is no such handler, and everything here says "no".
 */

import { CLIENT_HEADERS } from "@/api/clientHeaders";

type Message = { type: "capabilities" } | { type: "scan" };

declare global {
  interface Window {
    /** Only in a WebKit web view whose app has registered message handlers. */
    webkit?: {
      messageHandlers?: {
        simplePaperless?: { postMessage: (message: Message) => Promise<unknown> };
      };
    };
  }
}

export interface NativeCapabilities {
  /** The device can scan paper with its camera: an iPhone or iPad, not a Mac. */
  scan: boolean;
}

const NONE: NativeCapabilities = { scan: false };

const handler = () => window.webkit?.messageHandlers?.simplePaperless;

/** True inside the native app. */
export function isNativeShell(): boolean {
  return handler() !== undefined;
}

/** Async, so that a handler that throws at once and one that rejects are the same to the caller. */
async function ask(message: Message): Promise<unknown> {
  const shell = handler();
  if (!shell) throw new Error("Not inside the native app");
  return shell.postMessage(message);
}

/** App and client are updated separately, so an answer is checked like one from outside. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

// ── Capabilities ─────────────────────────────────────────────────────────

let capabilities = NONE;
let asked = false;
const listeners = new Set<() => void>();

async function learnCapabilities(): Promise<void> {
  try {
    const answer = await ask({ type: "capabilities" });
    if (!isRecord(answer) || answer.scan !== true) return;
    capabilities = { scan: true };
    for (const listener of listeners) listener();
  } catch {
    // An app that cannot say what it can do is treated as one that can do nothing more.
  }
}

/** What is known so far: nothing until the app has answered. The same object until it changes. */
export function getNativeCapabilities(): NativeCapabilities {
  return capabilities;
}

/**
 * Hear of the capabilities once they are known. The first one to listen asks for them, and nobody
 * after that: they do not change while the app runs. Returns the undo.
 */
export function subscribeToNativeCapabilities(listener: () => void): () => void {
  listeners.add(listener);
  if (!asked && isNativeShell()) {
    asked = true;
    void learnCapabilities();
  }
  return () => listeners.delete(listener);
}

// ── Scanning ─────────────────────────────────────────────────────────────

/** An id of the app becomes a part of a path, so nothing that could lead elsewhere. */
const SHELL_ID = /^[A-Za-z0-9_-]{1,64}$/;

interface InboxFile {
  id: string;
  name: string;
  type: string;
}

/** The scanned file, or `null` when the user cancelled. Throws for anything that is neither. */
function readScan(answer: unknown): InboxFile | null {
  if (isRecord(answer)) {
    const { file } = answer;
    if (file === null) return null;
    if (isRecord(file)) {
      const { id, name, type } = file;
      if (
        typeof id === "string" &&
        SHELL_ID.test(id) &&
        typeof name === "string" &&
        name !== "" &&
        typeof type === "string"
      ) {
        return { id, name, type };
      }
    }
  }
  throw new Error("The app answered a scan with something unknown");
}

/**
 * Open the scanner of the device and wait for the file, or `null` when the user cancelled.
 * `signal` drops the result; the scanner itself is closed by the user alone.
 */
export async function scanDocument({ signal }: { signal?: AbortSignal } = {}): Promise<File | null> {
  const scan = readScan(await ask({ type: "scan" }));
  signal?.throwIfAborted();
  if (!scan) return null;
  // Not through `api`, as everything for the gateway is: this address is the app's own, outside
  // `/api/v1`. The gateway never sees it, and its session, errors and sign-on have no part in it.
  // The app hands the file out once, so there is no second attempt and nothing to keep.
  const response = await fetch(`/shell/inbox/${scan.id}`, { cache: "no-store", signal });
  if (!response.ok) throw new Error(`The app did not hand out the scan: HTTP ${response.status}`);
  return new File([await response.blob()], scan.name, { type: scan.type });
}

// ── Bodies with files ────────────────────────────────────────────────────

/** The request that carries it is sent without a body: the app puts in the one staged under this id. */
export const STAGED_BODY_HEADER = "X-Shell-Body";

const OUTBOX = "/shell/outbox";

/** As much of a file as is in the memory of the page at a time. */
const PIECE_BYTES = 4 * 1024 * 1024;

/** The app has refused a body. What it answered has the shape of the gateway's errors. */
export class StagingRefusedError extends Error {
  readonly status: number;
  readonly body: string;

  constructor(status: number, body: string) {
    super(`The app did not take the body: HTTP ${status}`);
    this.name = "StagingRefusedError";
    this.status = status;
    this.body = body;
  }
}

async function postToOutbox(
  path: string,
  piece?: ArrayBuffer,
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  const response = await fetch(path, {
    method: "POST",
    cache: "no-store",
    headers: {
      ...CLIENT_HEADERS,
      ...(piece && { "Content-Type": "application/octet-stream" }),
    },
    body: piece,
    signal,
  });
  const text = await response.text();
  if (!response.ok) throw new StagingRefusedError(response.status, text);
  const answer: unknown = JSON.parse(text);
  if (!isRecord(answer)) throw new Error("The app answered with something unknown");
  return answer;
}

/**
 * Hand a body with files to the app, and get the id for `STAGED_BODY_HEADER`. WebKit drops the bytes
 * of a `Blob` or `File` from a request to the app's own scheme, but plain bytes arrive. So it goes
 * there in pieces of these, one at a time, outside of the gateway.
 *
 * Rejects with a `StagingRefusedError`, with an `AbortError`, or with whatever else went wrong. The
 * app keeps nothing then. After a success, whoever does not use the id calls `dropStagedBody`.
 */
export async function stageBody(
  body: Blob,
  { signal }: { signal?: AbortSignal } = {},
): Promise<string> {
  signal?.throwIfAborted();
  // Not with the signal: the app keeps a few bodies only, and one whose id never arrived would
  // take a place until it expires.
  const { id } = await postToOutbox(OUTBOX);
  if (typeof id !== "string" || !SHELL_ID.test(id)) {
    throw new Error("The app gave a body an unknown kind of id");
  }
  try {
    for (let start = 0; start < body.size; start += PIECE_BYTES) {
      signal?.throwIfAborted();
      const end = Math.min(start + PIECE_BYTES, body.size);
      const piece = await body.slice(start, end).arrayBuffer();
      const { size } = await postToOutbox(`${OUTBOX}/${id}`, piece, signal);
      // A piece that is missing or there twice would make a broken document, and nobody would notice.
      if (size !== end) throw new Error(`The app has ${String(size)} bytes instead of ${end}`);
    }
    signal?.throwIfAborted();
    return id;
  } catch (err) {
    dropStagedBody(id);
    throw err;
  }
}

/** Nobody needs this body any more. Harmless for one that was used or dropped before. */
export function dropStagedBody(id: string): void {
  // Nobody waits for it, and if it fails, the app lets go of the body by itself after a while.
  fetch(`${OUTBOX}/${id}`, { method: "DELETE", cache: "no-store", headers: CLIENT_HEADERS }).catch(
    () => {},
  );
}
