/**
 * The native app around the web client, and the one place that knows about it. The apps for iPhone,
 * iPad and Mac show this client in a web view and answer its requests themselves. What only the
 * device can do is asked for through a WebKit message handler, which answers with a promise. In a
 * browser there is no such handler, and everything here says "no".
 */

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

interface InboxFile {
  id: string;
  name: string;
  type: string;
}

/** It becomes a part of a path, so nothing that could lead elsewhere. */
const INBOX_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** The scanned file, or `null` when the user cancelled. Throws for anything that is neither. */
function readScan(answer: unknown): InboxFile | null {
  if (isRecord(answer)) {
    const { file } = answer;
    if (file === null) return null;
    if (isRecord(file)) {
      const { id, name, type } = file;
      if (
        typeof id === "string" &&
        INBOX_ID.test(id) &&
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
