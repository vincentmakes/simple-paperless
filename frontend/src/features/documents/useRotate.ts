import { useCallback, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "@/api/client";
import type { QuarterTurn } from "@/components/filePreview/PreviewToolbar";
import { useAuth } from "@/hooks/useAuth";
import { useNotify } from "@/hooks/useNotify";
import { appEvents } from "@/lib/appEvents";
import { followTask, sleep } from "@/lib/followTask";
import { isGone } from "@/lib/isGone";
import type { BulkEditAccepted, DocumentDetail, DocumentRow } from "@/types";
import type { Rotate } from "./rotateContext";
import { useNotSaved } from "./useNotSaved";

/** How long to wait for the task, which only starts the work. */
export const TASK_TIMEOUT_MS = 60_000;
/**
 * How long to wait for the file afterwards. Paperless-ngx reads the text of every page again, which
 * takes minutes for a long scan on a small server.
 */
export const FILE_TIMEOUT_MS = 10 * 60_000;
/** A short document is there within seconds. For a long one, asking often would not help. */
const FIRST_LOOK_MS = 2_000;
const SLOWEST_LOOK_MS = 10_000;
const lookDelay = (attempt: number) => Math.min(FIRST_LOOK_MS * 1.25 ** attempt, SLOWEST_LOOK_MS);

/**
 * Turns all pages of a PDF, for everybody. Paperless-ngx does so in two tasks: the one it names
 * makes the turned file and only queues the other, which stores it as a new version of the
 * document. Nothing leads from the first to the second, so the document itself is asked until it
 * has the version. It goes on when the page is left, but not after the session. A reload of the
 * browser forgets it: Paperless-ngx turns the document all the same, but nobody says so here, and
 * the buttons are free again before it is done.
 */
export function useRotate(): Rotate {
  const { t } = useTranslation("documents");
  const notify = useNotify();
  const notSaved = useNotSaved();
  const { sessionSignal: signal } = useAuth();
  // This knows at once, the state only after the next render.
  const running = useRef(new Map<number, QuarterTurn>());
  const [pending, setPending] = useState<Rotate["pending"]>(() => new Map());

  const turn = useCallback(
    async ({ id, title }: DocumentRow, degrees: QuarterTurn): Promise<boolean> => {
      const path = `/documents/${id}`;
      // Read first: the row may be hours old, and an older turn would be taken for this one.
      const before = await api.get<DocumentDetail>(path);
      if (signal.aborted) return false;
      const accepted = await api.post<BulkEditAccepted>(`${path}/rotate`, { degrees });
      if (signal.aborted) return false;
      if (accepted.task_id !== null) {
        const outcome = await followTask(accepted.task_id, { timeoutMs: TASK_TIMEOUT_MS, signal });
        if (signal.aborted) return false;
        if (outcome.status === "failure") {
          const { message } = outcome;
          notify.error(
            message ? t("rotate.failedBecause", { title, message }) : t("rotate.failed", { title }),
          );
          return false;
        }
        // Whoever may not ask for tasks still sees the document change.
      }
      const turned = await hasNewVersion(path, before.file_version, signal);
      if (signal.aborted) return false;
      appEvents.emit("documentsChanged", { ids: [id] });
      if (turned) notify.success(t("rotate.done", { title }));
      else notify.info(t("rotate.unconfirmed", { title }));
      return turned;
    },
    [notify, signal, t],
  );

  const rotate = useCallback<Rotate["rotate"]>(
    async (document, degrees) => {
      const { id, title } = document;
      if (running.current.has(id) || signal.aborted) return false;
      running.current.set(id, degrees);
      setPending(new Map(running.current));
      try {
        return await turn(document, degrees);
      } catch (err) {
        if (signal.aborted) return false;
        notSaved(title, err);
        if (isGone(err)) appEvents.emit("documentsChanged", { ids: [id], deleted: true });
        return false;
      } finally {
        running.current.delete(id);
        setPending(new Map(running.current));
      }
    },
    [notSaved, signal, turn],
  );
  return useMemo(() => ({ rotate, pending }), [rotate, pending]);
}

/** Resolves to `true` once the document has another file, and to `false` if that takes too long. */
async function hasNewVersion(
  path: string,
  before: number | null,
  signal: AbortSignal,
): Promise<boolean> {
  const giveUpAt = Date.now() + FILE_TIMEOUT_MS;
  for (let attempt = 0; Date.now() < giveUpAt; attempt += 1) {
    await sleep(lookDelay(attempt), signal);
    if (signal.aborted) break;
    try {
      const now = await api.get<DocumentDetail>(path, { signal });
      if (now.file_version !== before) return true;
    } catch (err) {
      // A server that is busy for a moment is asked again.
      if (isGone(err)) throw err;
    }
  }
  return false;
}
