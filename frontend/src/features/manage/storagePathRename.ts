import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { api, ApiError } from "@/api/client";
import { useAuth } from "@/hooks/useAuth";
import { useNotify } from "@/hooks/useNotify";
import { REFERENCE_PATHS } from "@/hooks/useReferenceData";
import { apiErrorMessage } from "@/lib/apiErrorMessage";
import { appEvents } from "@/lib/appEvents";
import { isInside, renamedInside, type StoragePathNode } from "@/lib/storagePathTree";
import type { StoragePath } from "@/types";

/** The limit of Paperless-ngx itself. */
export const MAX_NAME_LENGTH = 128;

export interface Rename {
  item: StoragePath;
  name: string;
}

/** The storage paths that go along when their folder gets this name: those the user may change. */
export const renamesInside = (node: StoragePathNode, name: string): Rename[] =>
  renamedInside(node, name).filter((r) => r.item.user_can_change && r.item.name !== r.name);

interface NameCheck {
  /** The new full name. */
  name: string;
  /** The storage path that gets it itself: `null` a new one, `undefined` none, for a mere folder. */
  item?: StoragePath | null;
  /** What goes along. */
  renames: readonly Rename[];
  all: readonly StoragePath[];
  node?: StoragePathNode;
  /** The error is shown at the field the user changed. */
  folderChanged: boolean;
}

/**
 * What Paperless-ngx would refuse on the way, found before the first request: a rename that stops
 * halfway leaves one folder in two places.
 */
export function useNameProblem() {
  const { t } = useTranslation("manage");
  return ({ name, item, renames, all, node, folderChanged }: NameCheck): { name?: string; folder?: string } => {
    if (node && renames.length > 0 && isInside(node, name)) {
      // A "/" typed into the name does it too.
      return { [folderChanged ? "folder" : "name"]: t("form.folderIntoItself") };
    }
    const changed = [
      ...(item === undefined || item?.name === name ? [] : [{ id: item?.id, name }]),
      ...renames.map((r) => ({ id: r.item.id, name: r.name })),
    ];
    const tooLong = changed.find((entry) => entry.name.length > MAX_NAME_LENGTH);
    if (tooLong) return { name: t("form.fullNameTooLong", { name: tooLong.name, max: MAX_NAME_LENGTH }) };
    const ids = new Set(changed.map(({ id }) => id));
    // Those that keep their name first, then each new one: two that move can meet as well.
    const names = new Set(all.filter(({ id }) => !ids.has(id)).map((other) => other.name));
    const taken = changed.find((entry) => names.has(entry.name) || !names.add(entry.name));
    return taken ? { name: t("form.nameTaken", { name: taken.name }) } : {};
  };
}

/**
 * Renames storage paths one after the other and says how it went. Paperless-ngx has no request for
 * several at once, so this can stop halfway. It stops at the first refusal: what comes after
 * it is still in the old folder then, and the same rename can be made again. The one it stopped at
 * may have been renamed all the same, if only the answer was lost: the message does not deny it.
 * `done` counts those that have been renamed already.
 *
 * It goes on when the page is left, but not after the session it was started in: the rest would be
 * renamed as the next user, and the message would show them a name. The sign-in page has said by
 * then what happened.
 */
export function useRenameStoragePaths() {
  const { t } = useTranslation("manage");
  const notify = useNotify();
  const { sessionSignal } = useAuth();
  return useCallback(
    async (renames: readonly Rename[], done = 0) => {
      const count = done + renames.length;
      try {
        for (const { item, name } of renames) {
          if (sessionSignal.aborted) return;
          try {
            await api.patch<StoragePath>(`${REFERENCE_PATHS.storagePaths}/${item.id}`, { name });
          } catch (err) {
            if (sessionSignal.aborted) return;
            if (err instanceof ApiError && err.code === "not_authenticated") return;
            const reason = apiErrorMessage(err, t);
            notify.error(t("renameStopped", { done, count, name: item.name, reason }));
            return;
          }
          done += 1;
        }
        if (!sessionSignal.aborted) notify.success(t("renamed", { count }));
      } finally {
        // The reference data listens to this and loads the list again, whatever has come of it.
        if (!sessionSignal.aborted) appEvents.emit("referenceDataChanged", { kind: "storagePaths" });
      }
    },
    [t, notify, sessionSignal],
  );
}
