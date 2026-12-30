import { useCallback, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, ApiError } from "@/api/client";
import type { QuarterTurn } from "@/components/filePreview/PreviewToolbar";
import { useAuth } from "@/hooks/useAuth";
import { useNotify } from "@/hooks/useNotify";
import { appEvents } from "@/lib/appEvents";
import { followTask, pollDelay, sleep } from "@/lib/followTask";
import type { BulkEditAccepted, DocumentDetail, DocumentRow } from "@/types";
import type { Rotate } from "./rotateContext";
import { useNotSaved } from "./useNotSaved";

/** How long to wait for the task, which only starts the work. */
export const TASK_TIMEOUT_MS = 60_000;
/** How long to wait for the file afterwards. Paperless-ngx reads its text again, page by page. */
export const FILE_TIMEOUT_MS = 120_000;

const isGone = (err: unknown) => err instanceof ApiError && err.status === 404;

/**
 * Turns all pages of a PDF, for everybody. Paperless-ngx does so in two tasks: the one it names
 * makes the turned file and only queues the other, which stores it as a new version of the
 * document. Nothing leads from the first to the second, so the document itself is asked until it
 * has the version. It goes on when the page is left, but not after the session.
 */
export function useRotate(): Rotate {
  const { t } = useTranslation("documents");
  const notify = useNotify();
  const notSaved = useNotSaved();
  const { sessionSignal: signal } = useAuth();
  // This knows at once, the state only after the next render.
  const running = useRef(new Set<number>());
  const [pending, setPending] = useState<ReadonlySet<number>>(() => new Set());
  const [turned, setTurned] = useState<ReadonlyMap<number, DocumentDetail>>(() => new Map());

  const turn = useCallback(
    async ({ id, title }: DocumentRow, degrees: QuarterTurn) => {
      const path = `/documents/${id}`;
      // Read first: the row may be hours old, and an older turn would be taken for this one.
      const before = await api.get<DocumentDetail>(path);
      if (signal.aborted) return;
      const accepted = await api.post<BulkEditAccepted>(`${path}/rotate`, { degrees });
      if (signal.aborted) return;
      if (accepted.task_id !== null) {
        const outcome = await followTask(accepted.task_id, { timeoutMs: TASK_TIMEOUT_MS, signal });
        if (signal.aborted) return;
        if (outcome.status === "failure") {
          const { message } = outcome;
          notify.error(
            message ? t("rotate.failedBecause", { title, message }) : t("rotate.failed", { title }),
          );
          return;
        }
        // Whoever may not ask for tasks still sees the document change.
      }
      const after = await newVersion(path, before.file_version, signal);
      if (signal.aborted) return;
      if (after) setTurned((known) => new Map(known).set(id, after));
      appEvents.emit("documentsChanged", { ids: [id] });
      if (after) notify.success(t("rotate.done"));
      else notify.info(t("rotate.unconfirmed", { title }));
    },
    [notify, signal, t],
  );

  const rotate = useCallback<Rotate["rotate"]>(
    (document, degrees) => {
      const { id, title } = document;
      if (running.current.has(id) || signal.aborted) return;
      running.current.add(id);
      setPending(new Set(running.current));
      turn(document, degrees)
        .catch((err: unknown) => {
          if (signal.aborted) return;
          notSaved(title, err);
          if (isGone(err)) appEvents.emit("documentsChanged", { ids: [id], deleted: true });
        })
        .finally(() => {
          running.current.delete(id);
          setPending(new Set(running.current));
        });
    },
    [notSaved, signal, turn],
  );
  return useMemo(() => ({ rotate, pending, turned }), [rotate, pending, turned]);
}

/** The document once it has another file, or `null` if that takes too long. */
async function newVersion(
  path: string,
  before: number | null,
  signal: AbortSignal,
): Promise<DocumentDetail | null> {
  const giveUpAt = Date.now() + FILE_TIMEOUT_MS;
  for (let attempt = 0; Date.now() < giveUpAt; attempt += 1) {
    await sleep(pollDelay(attempt), signal);
    if (signal.aborted) break;
    try {
      const now = await api.get<DocumentDetail>(path, { signal });
      if (now.file_version !== before) return now;
    } catch (err) {
      // A server that is busy for a moment is asked again.
      if (isGone(err)) throw err;
    }
  }
  return null;
}
