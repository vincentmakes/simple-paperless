import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, ApiError } from "@/api/client";
import {
  changedFields,
  serverErrors,
  toValues,
  validate,
  type DocumentField,
} from "@/features/document-detail/documentForm";
import { problemText } from "@/features/document-detail/problemText";
import { useDoneText } from "@/features/document-detail/useDoneText";
import { useAppEvent } from "@/hooks/useAppEvent";
import { useAuth } from "@/hooks/useAuth";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useNotify } from "@/hooks/useNotify";
import { useReferenceName } from "@/hooks/useReferenceData";
import { useInboxTagIds, useTagTree } from "@/hooks/useTagTree";
import { appEvents, type AppEvents } from "@/lib/appEvents";
import { isGone } from "@/lib/isGone";
import { isInInbox } from "@/lib/tagTree";
import type { DocumentDetail, DocumentPatch, DocumentRow } from "@/types";
import { toRow } from "../useDocuments";
import { useNotSaved } from "../useNotSaved";

export type QuickField = Exclude<DocumentField, "archive_serial_number">;
type SingleField = Exclude<QuickField, "tags">;
type Errors = Partial<Record<QuickField, string>>;

/** Going through the rows does not start a request for each of them. */
export const SETTLE_DELAY_MS = 150;

/** A panel can stay open for hours. What was known longer ago than this is read again before a change. */
const KNOWN_FOR_MS = 10_000;

/** One message at a time offers an Undo, and it is for the latest change. */
const MESSAGE = "quick-edit";

interface Change {
  field: QuickField;
  /**
   * Applied to what is stored when its turn comes, not to what was on screen: the
   * change before it may have failed.
   */
  apply: (stored: DocumentRow) => DocumentRow;
  /** What to send in place of the fields that `apply` changes, when the server works them out. */
  patch?: DocumentPatch;
  /** `info`: it was carried out, but has not come to what was asked for. */
  said: (before: DocumentRow, saved: DocumentRow) => string | { info: string };
  /** The way back from here, given what was stored before and since. Absent for an Undo. */
  revert?: (before: DocumentRow, saved: DocumentRow) => Change["apply"] | undefined;
  /** "Remove from inbox": the panel may go on to another document after it. */
  leavesInbox?: boolean;
}

interface Entry {
  /** As the list has it, and perhaps has had it for hours: to look at, never to build a change on. */
  row: DocumentRow;
  /** As the server has it, from the latest answer; and when that was. */
  stored?: DocumentRow;
  storedAt: number;
  /** To be read again: not read yet, or changed elsewhere since. */
  unread: boolean;
  /** Whether the list has to hear of news from the next read. */
  tellList: boolean;
  /** In the order they were made. The first one is on its way. */
  waiting: readonly Change[];
  /** One request at a time, reads included: so no answer can be older than the one before it. */
  busy: boolean;
}

const time = (document: DocumentRow) => Date.parse(document.modified);

/** What to show without the waiting changes: the list may be ahead for a moment, too. */
function storedOf({ row, stored }: Pick<Entry, "row" | "stored">): DocumentRow {
  return stored && time(row) <= time(stored) ? stored : row;
}

/** In what the panel shows. Not by `modified`: not every change on the server has to move it. */
const differ = (a: DocumentRow, b: DocumentRow) =>
  a.user_can_change !== b.user_can_change ||
  a.file_version !== b.file_version ||
  Object.keys(changedFields(a, toValues(b))).length > 0;

/** How long the list may take to fetch a change that it was told about. */
const CATCHING_UP_MS = 10_000;

/** A change elsewhere that named the document: the list has heard of it as well, and asks by itself. */
interface Announced {
  at: number;
  /** The row at that moment, if the panel had shown the document before. */
  row?: DocumentRow;
}

/** Whether the list may still have the row from before the change. */
const isCatchingUp = (row: DocumentRow, announced: Announced | undefined) =>
  announced !== undefined &&
  Date.now() - announced.at < CATCHING_UP_MS &&
  (!announced.row || (row.modified === announced.row.modified && !differ(row, announced.row)));

const shownOf = (entry: Entry) =>
  entry.waiting.reduce((document, change) => change.apply(document), storedOf(entry));

export interface QuickEdit {
  /** With the changes that are still on their way. */
  document: DocumentRow;
  errors: Errors;
  /** `false`: refused before it was sent, and `errors` says why. */
  set: <K extends SingleField>(field: K, value: DocumentRow[K]) => boolean;
  addTag: (id: number) => void;
  removeTag: (id: number) => void;
  /** Give the document this tag, on which an AI tool analyses it again. */
  analyseAgain: (tag: number) => void;
  /** Take the document out of the inbox. */
  finish: () => void;
  /** That is on its way. */
  finishing: boolean;
  /** The field is back to what is stored. */
  clearError: (field: QuickField) => void;
}

/**
 * Edits of the document in the preview, each saved as it is made: one field per request, and
 * one request after the other for the same document. A change shows at once and is taken back
 * when it fails. `onSaved` gets each state the list does not have yet.
 *
 * A change is built on the document as the server has it, which is read when the panel shows it.
 * The tags are sent as a whole list, so one built on an old row would remove what was added since.
 * What someone changes between that read and the request is still lost, as it is in the web
 * interface of Paperless-ngx: its API has no way to say "only if nothing changed".
 *
 * `onLeftInbox` is told of a document that "Remove from inbox" has taken out while the user was looking at
 * it, and says whether the panel shows another one now.
 */
export function useQuickEdit(
  row: DocumentRow | null,
  onSaved: (document: DocumentRow) => void,
  { open, covered, onLeftInbox }: { open: boolean; covered: boolean; onLeftInbox: (id: number) => boolean },
): QuickEdit | null {
  const { t } = useTranslation("documents");
  const notify = useNotify();
  const nameOf = useReferenceName();
  const tree = useTagTree();
  const inboxTagIds = useInboxTagIds();
  const doneText = useDoneText();
  const { sessionSignal } = useAuth();
  // Those of rows shown before stay: their requests may still be running.
  const [entries] = useState(() => new Map<number, Entry>());
  const announced = useRef(new Map<number, Announced>());
  const [, render] = useReducer((n: number) => n + 1, 0);
  const [errors, setErrors] = useState<{ id?: number; fields: Errors }>({ fields: {} });
  const lastChange = useRef<Change | null>(null);
  /** The removal after which the panel has gone on, or its Undo. What is said of it is said at another document. */
  const leftBehind = useRef<Change | null>(null);
  const id = row?.id;

  const visible = open && !covered;
  const latest = useRef({ id, visible, onSaved, onLeftInbox, nameOf, doneText, inboxTagIds });
  const entryOf = useCallback(
    (document: DocumentRow) => {
      let entry = entries.get(document.id);
      if (!entry) {
        entry = { row: document, storedAt: 0, unread: true, tellList: false, waiting: [], busy: false };
        entries.set(document.id, entry);
      }
      return entry;
    },
    [entries],
  );
  useLayoutEffect(() => {
    latest.current = { id, visible, onSaved, onLeftInbox, nameOf, doneText, inboxTagIds };
    if (row) entryOf(row).row = row;
  });
  useLayoutEffect(
    () => () => {
      latest.current = { ...latest.current, visible: false };
    },
    [],
  );

  // What is said about one document must not be read as being about the next. Only a removal after which
  // the panel has gone on by itself is still talked about there: its Undo would be gone before anybody has seen it.
  useEffect(
    () => () => {
      setErrors({ fields: {} });
      if (!leftBehind.current || leftBehind.current !== lastChange.current) notify.dismiss(MESSAGE);
    },
    [id, notify],
  );

  /** Only about the document that is shown. */
  const setError = useCallback((of: number, field: QuickField, message: string | undefined) => {
    if (latest.current.id !== of) return;
    setErrors((now) => ({ id: of, fields: { ...(now.id === of && now.fields), [field]: message } }));
  }, []);

  /** Not a word would leave the user believing that it was saved. */
  const sayNotSaved = useNotSaved();
  const notSaved = useCallback(
    (entry: Entry, err: unknown) => sayNotSaved(storedOf(entry).title, err),
    [sayNotSaved],
  );

  const fail = useCallback(
    (entry: Entry, field: QuickField, err: unknown) => {
      const { id: shown, visible: seen } = latest.current;
      if (!seen || shown !== entry.row.id) {
        notSaved(entry, err);
        return;
      }
      const refused = err instanceof ApiError && err.code === "validation_error";
      const { byField, rest } = serverErrors(refused ? err.fields : undefined);
      const message = byField[field];
      if (message) setError(entry.row.id, field, message);
      if (rest || !message) notify.apiError(err);
    },
    [notSaved, notify, setError],
  );

  /** Tells the others, without taking it for a change that was made elsewhere. */
  const emitting = useRef(false);
  const emit = useCallback((payload: AppEvents["documentsChanged"]) => {
    emitting.current = true;
    appEvents.emit("documentsChanged", payload);
    emitting.current = false;
  }, []);

  /** `false`: it could not be read, and what was waiting for it is given up. */
  const read = useCallback(
    async (entry: Entry): Promise<boolean> => {
      const { id: of } = entry.row;
      const { tellList } = entry;
      const asked = entry.waiting.length > 0;
      // Before the request: a change elsewhere while it runs asks for another one.
      entry.unread = false;
      entry.tellList = false;
      try {
        const answer = await api.get<DocumentDetail>(`/documents/${of}`);
        if (sessionSignal.aborted) return false;
        entry.stored = toRow(answer);
        entry.storedAt = Date.now();
      } catch (err) {
        if (sessionSignal.aborted) return false;
        entry.unread = true;
        const gone = isGone(err);
        // A change that was made while this ran has not had its try yet.
        if (!asked && !gone) return entry.waiting.length > 0;
        if (entry.waiting.length > 0) {
          entry.waiting = [];
          render();
          notSaved(entry, err);
        }
        if (gone) emit({ ids: [of], deleted: true });
        return false;
      }
      render();
      // Announced a second time, the change of somebody else would look like one more: whoever made
      // it would take back their Undo, and the panel would keep a document that they took off the list.
      const listKnows = isCatchingUp(entry.row, announced.current.get(of));
      if (tellList && !entry.unread && !listKnows && differ(entry.row, entry.stored)) {
        latest.current.onSaved(entry.stored);
        emit({ ids: [of] });
      }
      return true;
    },
    [emit, notSaved, sessionSignal],
  );

  /**
   * On to the next document, if the user is still at this one: whoever has gone elsewhere meanwhile
   * stays there, and so does whoever has changed something else in it.
   */
  const goOn = useCallback((change: Change, document: DocumentRow) => {
    const { id: shown, visible: seen, inboxTagIds: inbox, onLeftInbox: next } = latest.current;
    if (!change.leavesInbox || lastChange.current !== change) return;
    if (!seen || shown !== document.id || isInInbox(document.tags, inbox)) return;
    if (next(document.id)) leftBehind.current = change;
  }, []);

  /**
   * Read one document if need be, and send what is waiting for it, one after the other. It goes on
   * when the panel closes, but not after the session: the rest would be sent as the next user.
   */
  const work = useCallback(
    async (entry: Entry, enqueue: (entry: Entry, change: Change) => void) => {
      if (entry.busy) return;
      entry.busy = true;
      while (!sessionSignal.aborted && (entry.unread || entry.waiting.length > 0)) {
        if (entry.unread || !entry.stored || Date.now() - entry.storedAt > KNOWN_FOR_MS) {
          if (await read(entry)) continue;
          break;
        }
        const [change] = entry.waiting;
        const before = entry.stored;
        const changes = changedFields(before, toValues(change.apply(before)));
        const done = () => {
          entry.waiting = entry.waiting.slice(1);
          render();
        };
        if (Object.keys(changes).length === 0) {
          done();
          // Somebody else was faster, and it is out all the same.
          goOn(change, before);
          continue;
        }
        let saved: DocumentRow;
        try {
          const answer = await api.patch<DocumentDetail>(
            `/documents/${before.id}`,
            change.patch ?? changes,
          );
          if (sessionSignal.aborted) break;
          saved = toRow(answer);
        } catch (err) {
          if (sessionSignal.aborted) break;
          done();
          fail(entry, change.field, err);
          continue;
        }
        entry.stored = saved;
        entry.storedAt = Date.now();
        done();
        latest.current.onSaved(saved);
        emit({ ids: [saved.id] });
        if (lastChange.current !== change) continue;
        if (latest.current.id !== saved.id && leftBehind.current !== change) continue;
        const revert = change.revert?.(before, saved);
        const said = change.said(before, saved);
        const [say, text] =
          typeof said === "string" ? [notify.success, said] : [notify.info, said.info];
        say(text, {
          key: MESSAGE,
          action: revert && {
            label: t("preview.undo"),
            onClick: () => {
              // The button is still there while its message fades out.
              if (lastChange.current !== change) return;
              const undo: Change = {
                field: change.field,
                apply: revert,
                said: () => t("preview.undone"),
              };
              if (leftBehind.current === change) leftBehind.current = undo;
              enqueue(entry, undo);
            },
          },
        });
        // After the message, which is about this document.
        goOn(change, saved);
      }
      entry.busy = false;
    },
    [emit, fail, goOn, notify, read, sessionSignal, t],
  );

  const enqueue = useCallback(
    (entry: Entry, change: Change) => {
      lastChange.current = change;
      notify.dismiss(MESSAGE);
      entry.waiting = [...entry.waiting, change];
      render();
      void work(entry, enqueue);
    },
    [notify, work],
  );

  const readAgain = useCallback(
    (entry: Entry, tellList = false) => {
      entry.unread = true;
      entry.tellList = tellList;
      void work(entry, enqueue);
    },
    [enqueue, work],
  );

  // When the panel has settled on a document, and when the full page above it is closed.
  const [settledId] = useDebouncedValue(id, SETTLE_DELAY_MS);
  const settled = visible && id !== undefined && settledId === id;
  const wasCovered = useRef(false);
  useEffect(() => {
    const uncovered = wasCovered.current && !covered;
    wasCovered.current = covered;
    const entry = settled && entries.get(settledId!);
    // The full page tells the list of its changes by itself.
    if (entry) readAgain(entry, !uncovered);
  }, [settled, settledId, covered, entries, readAgain]);

  // A reload of the list may bring news as well.
  useEffect(() => {
    const entry = settled && row && entries.get(row.id);
    if (!entry || !entry.stored || time(row) < time(entry.stored)) return;
    if (differ(row, entry.stored)) readAgain(entry);
  }, [settled, row, entries, readAgain]);

  useAppEvent("documentsChanged", ({ ids, deleted }) => {
    if (emitting.current || deleted) return;
    // Without ids it may not be about a document at all, so none counts as announced.
    for (const of of ids ?? []) announced.current.set(of, { at: Date.now(), row: entries.get(of)?.row });
    for (const [of, entry] of entries) {
      if (ids && !ids.includes(of)) continue;
      if (settled && of === id) readAgain(entry);
      // Read when it is shown, or before a change that is still waiting.
      else entry.unread = true;
    }
  });

  // Bound to the document: a picker that creates an entry answers later, perhaps after the
  // panel has moved on, and means the document it was opened for.
  const actions = useMemo(() => {
    if (!row) return null;
    const known = () => entryOf(row);
    const change = (next: Change) => enqueue(known(), next);
    const say = (field: QuickField, message?: string) => setError(row.id, field, message);
    const plus = (tags: readonly number[]) => (document: DocumentRow) => ({
      ...document,
      tags: tree.change(document.tags, { add: tags }),
    });
    const minus = (tag: number) => (document: DocumentRow) => ({
      ...document,
      tags: tree.change(document.tags, { remove: [tag] }),
    });
    /** Takes tags back that were added. One stays if another tag has come below it since. */
    const without = (tags: readonly number[]) => (document: DocumentRow) => ({
      ...document,
      tags: tree.withAbove(document.tags.filter((other) => !tags.includes(other))),
    });
    const lacking = (a: DocumentRow, b: DocumentRow) => b.tags.filter((id) => !a.tags.includes(id));
    const tagName = (tag: number) => latest.current.nameOf("tags", tag) ?? "";
    const said: Record<SingleField, () => string> = {
      title: () => t("preview.titleChanged"),
      correspondent: () => t("preview.correspondentChanged"),
      document_type: () => t("preview.documentTypeChanged"),
      storage_path: () => t("preview.storagePathChanged"),
      created: () => t("preview.createdChanged"),
    };

    const set: QuickEdit["set"] = (field, value) => {
      const document = shownOf(known());
      const values = { ...toValues(document), [field]: value };
      const patch = changedFields(document, values);
      const problem = validate(patch, values)[field];
      say(field, problem && problemText(problem, t));
      if (problem) return false;
      if (field in patch) {
        change({
          field,
          apply: (stored) => ({ ...stored, [field]: patch[field] }),
          said: said[field],
          revert: (before) => (stored) => ({ ...stored, [field]: before[field] }),
        });
      }
      return true;
    };
    /** `said` gets how many tags came with it, from above it. */
    const give = (tag: number, said: (count: number) => string) => {
      say("tags");
      const document = shownOf(known());
      if (document.tags.includes(tag)) return;
      const apply = plus([tag]);
      const count = lacking(document, apply(document)).length - 1;
      change({
        field: "tags",
        apply,
        said: () => said(count),
        revert: (before) => without(lacking(before, apply(before))),
      });
    };
    const addTag = (tag: number) =>
      give(tag, (count) =>
        count > 0
          ? t("preview.tagAddedWithAbove", { name: tagName(tag), count })
          : t("preview.tagAdded", { name: tagName(tag) }),
      );
    const analyseAgain = (tag: number) => give(tag, () => t("preview.analysisAsked"));
    const removeTag = (tag: number) => {
      say("tags");
      const document = shownOf(known());
      if (!document.tags.includes(tag)) return;
      const apply = minus(tag);
      const count = lacking(apply(document), document).length - 1;
      const name = () => tagName(tag);
      change({
        field: "tags",
        apply,
        said: () =>
          count > 0
            ? t("preview.tagRemovedWithBelow", { name: name(), count })
            : t("preview.tagRemoved", { name: name() }),
        revert: (before) => plus(lacking(apply(before), before)),
      });
    };
    const finish = () => {
      say("tags");
      if (!isInInbox(shownOf(known()).tags, inboxTagIds)) return;
      change({
        field: "tags",
        apply: (stored) => ({ ...stored, tags: tree.change(stored.tags, { remove: inboxTagIds }) }),
        // No list of tags: Paperless-ngx takes them off what the document has at that moment.
        patch: { remove_inbox_tags: true },
        leavesInbox: true,
        said: (before, saved) => {
          const { text, left } = latest.current.doneText(before.tags, saved);
          return left ? text : { info: text };
        },
        // What the answer lacks, not what was expected to go.
        revert: (before, saved) => {
          const gone = tree.goneWithInbox(before.tags, saved.tags);
          return gone.length > 0 ? plus(gone) : undefined;
        },
      });
    };
    return { set, addTag, removeTag, analyseAgain, finish, clearError: (field: QuickField) => say(field) };
  }, [row, tree, inboxTagIds, entryOf, enqueue, setError, t]);

  if (!row || !actions) return null;
  const entry = entries.get(row.id);
  return {
    document: entry ? shownOf({ ...entry, row }) : row,
    errors: errors.id === row.id ? errors.fields : {},
    finishing: entry?.waiting.some(({ leavesInbox }) => leavesInbox) ?? false,
    ...actions,
  };
}
