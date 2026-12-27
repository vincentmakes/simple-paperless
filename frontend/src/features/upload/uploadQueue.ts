import { api, ApiError, isAbortError } from "@/api/client";
import type { UploadAccepted, UploadTask } from "@/types";
import { toFormData, type UploadDetails } from "./uploadFiles";

export type UploadState =
  | { status: "queued" }
  /** `progress` is 0 to 1. */
  | { status: "uploading"; progress: number }
  /** Sent; Paperless-ngx reads the text and files it. */
  | { status: "processing" }
  | { status: "done"; documentId: number | null }
  /** `error` of the request, or `message` of the task that failed. */
  | { status: "failed"; error: unknown; message: string | null }
  /** Sent, but how it ended is not known. Not a failure: a retry would send it twice. */
  | { status: "delayed" };

export interface UploadItem {
  id: number;
  file: File;
  details: UploadDetails;
  state: UploadState;
}

export interface UploadQueueOptions {
  onDone: (documentId: number | null) => void;
}

/** Reading the text of a long scan takes minutes on a small server. */
const POLL_TIMEOUT_MS = 15 * 60_000;
const SLOWEST_POLL_MS = 5_000;

/** Often at first, for a small file is ready within seconds. */
export function pollDelay(attempt: number): number {
  return Math.min(1_000 * 1.25 ** Math.max(0, attempt - 4), SLOWEST_POLL_MS);
}

export interface UploadSummary {
  total: number;
  /** Waiting for their turn or being sent: closing the tab would lose them. */
  sending: number;
  processing: number;
  failed: number;
  /** 0 to 1 over all files. */
  progress: number;
}

/** Being sent counts for most of a file's bar, being processed for the rest. */
function share(state: UploadState): number {
  if (state.status === "queued") return 0;
  if (state.status === "uploading") return 0.8 * state.progress;
  return state.status === "processing" ? 0.85 : 1;
}

export function summarize(items: readonly UploadItem[]): UploadSummary {
  const count = (...states: UploadState["status"][]) =>
    items.filter((item) => states.includes(item.state.status)).length;
  return {
    total: items.length,
    sending: count("queued", "uploading"),
    processing: count("processing"),
    failed: count("failed"),
    progress: items.length
      ? items.reduce((sum, item) => sum + share(item.state), 0) / items.length
      : 0,
  };
}

let nextId = 0;

/**
 * Sends files one after the other and follows each until Paperless-ngx is done
 * with it. Lives outside React so that work goes on while dialogs and pages
 * come and go; read it with `useSyncExternalStore`.
 */
export class UploadQueue {
  private items: readonly UploadItem[] = [];
  private readonly listeners = new Set<() => void>();
  private readonly controllers = new Map<number, AbortController>();
  private sending = false;

  constructor(private readonly options: UploadQueueOptions) {}

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly getItems = () => this.items;

  add(files: readonly File[], details: UploadDetails): void {
    // One title for several documents would only hide their file names.
    const own = files.length === 1 ? details : { ...details, title: "" };
    this.set([
      ...this.items,
      ...files.map<UploadItem>((file) => ({
        id: ++nextId,
        file,
        details: own,
        state: { status: "queued" },
      })),
    ]);
    void this.sendNext();
  }

  /** Take a file that is waiting or being sent out of the queue. */
  cancel(id: number): void {
    const status = this.items.find((item) => item.id === id)?.state.status;
    if (status !== "queued" && status !== "uploading") return;
    this.controllers.get(id)?.abort();
    this.set(this.items.filter((item) => item.id !== id));
  }

  retry(id: number): void {
    if (this.items.find((item) => item.id === id)?.state.status !== "failed") return;
    this.update(id, { status: "queued" });
    void this.sendNext();
  }

  /** Forget the files that ended in one of these ways. */
  clear(...states: ("done" | "failed" | "delayed")[]): void {
    this.set(this.items.filter(({ state }) => !(states as string[]).includes(state.status)));
  }

  /** Stop all work, e.g. when the session ends. */
  stop(): void {
    for (const controller of this.controllers.values()) controller.abort();
    this.set([]);
  }

  private set(items: readonly UploadItem[]): void {
    this.items = items;
    for (const listener of [...this.listeners]) listener();
  }

  private update(id: number, state: UploadState): void {
    this.set(this.items.map((item) => (item.id === id ? { ...item, state } : item)));
  }

  private async sendNext(): Promise<void> {
    if (this.sending) return;
    const next = this.items.find((item) => item.state.status === "queued");
    if (!next) return;
    this.sending = true;
    try {
      await this.send(next);
    } finally {
      this.sending = false;
    }
    void this.sendNext();
  }

  /** Resolves once the file is with Paperless-ngx: the next one need not wait for more. */
  private async send({ id, file, details }: UploadItem): Promise<void> {
    const controller = new AbortController();
    const { signal } = controller;
    this.controllers.set(id, controller);
    this.update(id, { status: "uploading", progress: 0 });
    try {
      const { task_id } = await api.upload<UploadAccepted>(
        "/documents/upload",
        toFormData(file, details),
        {
          signal,
          onProgress: (progress) => {
            if (!signal.aborted) this.update(id, { status: "uploading", progress });
          },
        },
      );
      if (signal.aborted) return;
      this.update(id, { status: "processing" });
      void this.follow(id, task_id, signal);
    } catch (error) {
      this.controllers.delete(id);
      if (!signal.aborted && !isAbortError(error)) {
        this.update(id, { status: "failed", error, message: null });
      }
    }
  }

  private async follow(id: number, taskId: string, signal: AbortSignal): Promise<void> {
    const state = await this.outcome(taskId, signal);
    this.controllers.delete(id);
    if (signal.aborted) return;
    this.update(id, state);
    if (state.status === "done") this.options.onDone(state.documentId);
  }

  private async outcome(taskId: string, signal: AbortSignal): Promise<UploadState> {
    const giveUpAt = Date.now() + POLL_TIMEOUT_MS;
    for (let attempt = 0; Date.now() < giveUpAt; attempt += 1) {
      await sleep(pollDelay(attempt), signal);
      if (signal.aborted) break;
      try {
        const task = await api.get<UploadTask>(`/tasks/${taskId}`, { signal });
        if (task.status === "success") return { status: "done", documentId: task.document_id };
        if (task.status === "failure") {
          return { status: "failed", error: null, message: task.message };
        }
      } catch (err) {
        // Not known yet, or a server that is busy for a moment: ask again. A
        // refusal stays one; the file itself has been accepted all the same.
        const refused =
          err instanceof ApiError && ["permission_denied", "not_authenticated"].includes(err.code);
        if (refused) break;
      }
    }
    return { status: "delayed" };
  }
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done);
  });
}
