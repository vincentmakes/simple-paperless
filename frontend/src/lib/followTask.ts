import { api, ApiError } from "@/api/client";
import type { UploadTask } from "@/types";

const SLOWEST_POLL_MS = 5_000;

/** Often at first, for a small job is done within seconds. */
export function pollDelay(attempt: number): number {
  return Math.min(1_000 * 1.25 ** Math.max(0, attempt - 4), SLOWEST_POLL_MS);
}

export type TaskOutcome =
  | { status: "success"; task: UploadTask }
  | { status: "failure"; message: string | null }
  /** Not finished in time, cancelled, or this user may not ask. It may still succeed. */
  | { status: "unknown" };

/** Ask for a task of Paperless-ngx until it has ended or the time is up. Never rejects. */
export async function followTask(
  taskId: string,
  { timeoutMs, signal }: { timeoutMs: number; signal?: AbortSignal },
): Promise<TaskOutcome> {
  const giveUpAt = Date.now() + timeoutMs;
  for (let attempt = 0; Date.now() < giveUpAt; attempt += 1) {
    await sleep(pollDelay(attempt), signal);
    if (signal?.aborted) break;
    try {
      const task = await api.get<UploadTask>(`/tasks/${encodeURIComponent(taskId)}`, { signal });
      if (task.status === "success") return { status: "success", task };
      if (task.status === "failure") return { status: "failure", message: task.message };
    } catch (err) {
      // Not known yet, or a server that is busy for a moment: ask again. A
      // refusal stays one; the job itself has been accepted all the same.
      const refused =
        err instanceof ApiError && ["permission_denied", "not_authenticated"].includes(err.code);
      if (refused) break;
    }
  }
  return { status: "unknown" };
}

/** Ends early when the signal does. Never rejects. */
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener("abort", done);
  });
}
