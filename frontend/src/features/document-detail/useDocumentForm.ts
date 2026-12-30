import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, ApiError } from "@/api/client";
import { useAuth } from "@/hooks/useAuth";
import { useNotify } from "@/hooks/useNotify";
import { useTagTree } from "@/hooks/useTagTree";
import { appEvents } from "@/lib/appEvents";
import type { DocumentDetail, DocumentPatch } from "@/types";
import {
  changedFields,
  serverErrors,
  toValues,
  validate,
  type DocumentField,
  type DocumentValues,
} from "./documentForm";
import { problemText } from "./problemText";
import { useDoneText } from "./useDoneText";

type Errors = Partial<Record<DocumentField, string>>;

export interface DocumentForm {
  values: DocumentValues;
  errors: Errors;
  dirty: boolean;
  /** A change is on its way: the edits, the way out of the inbox, or the tag for the AI tool. */
  saving: boolean;
  set: <K extends DocumentField>(field: K, value: DocumentValues[K]) => void;
  /** Send the changes, if there are any. */
  save: () => Promise<void>;
  /**
   * Take the document out of the inbox. Only without unsaved changes, which it would not send. Resolves
   * to the stored document; `null` when nothing was changed, which has been said by then.
   */
  finish: () => Promise<DocumentDetail | null>;
  /**
   * Give the document this tag, on which an AI tool analyses it again. Only without unsaved changes,
   * like `finish`.
   */
  analyseAgain: (tag: number) => Promise<void>;
  discard: () => void;
}

/** The unsaved edits of one document. `onSaved` receives the server's answer. */
export function useDocumentForm(
  document: DocumentDetail,
  onSaved: (document: DocumentDetail) => void,
): DocumentForm {
  const { t } = useTranslation("detail");
  const notify = useNotify();
  const { sessionSignal } = useAuth();
  const doneText = useDoneText();
  const tree = useTagTree();
  /** Only what the user touched; everything else follows the document. */
  const [edits, setEdits] = useState<Partial<DocumentValues>>({});
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);

  const values = useMemo(() => ({ ...toValues(document), ...edits }), [document, edits]);
  const patch = useMemo(() => changedFields(document, values), [document, values]);
  const dirty = Object.keys(patch).length > 0;

  const set = useCallback<DocumentForm["set"]>((field, value) => {
    setEdits((current) => ({ ...current, [field]: value }));
    setErrors((current) => (current[field] ? { ...current, [field]: undefined } : current));
  }, []);

  const discard = useCallback(() => {
    setEdits({});
    setErrors({});
  }, []);

  /** `say` is called with the answer, once it is on screen. */
  const send = async (body: DocumentPatch, say: (saved: DocumentDetail) => void) => {
    setSaving(true);
    try {
      const saved = await api.patch<DocumentDetail>(`/documents/${document.id}`, body);
      // It may have been carried out, but the next user is not to hear of it.
      if (sessionSignal.aborted) return null;
      discard();
      onSaved(saved);
      appEvents.emit("documentsChanged", { ids: [saved.id] });
      say(saved);
      return saved;
    } catch (err) {
      if (sessionSignal.aborted) return null;
      const refused = err instanceof ApiError && err.code === "validation_error";
      const { byField, rest } = serverErrors(refused ? err.fields : undefined);
      setErrors(byField);
      if (rest) notify.apiError(err);
      return null;
    } finally {
      setSaving(false);
    }
  };

  const save = async () => {
    if (saving || !dirty) return;
    const problems = Object.entries(validate(patch, values));
    if (problems.length > 0) {
      setErrors(Object.fromEntries(problems.map(([field, code]) => [field, problemText(code, t)])));
      return;
    }
    await send(patch, () => notify.success(t("form.saved")));
  };

  const finish = async () => {
    if (saving || dirty) return null;
    return send({ remove_inbox_tags: true }, (saved) => {
      const { text, left } = doneText(document.tags, saved);
      if (left) notify.success(text);
      else notify.info(text);
    });
  };

  const analyseAgain = async (tag: number) => {
    if (saving || dirty) return;
    // With the tags above it, which Paperless-ngx adds as well.
    const tags = tree.change(document.tags, { add: [tag] });
    await send({ tags }, () => notify.success(t("done.analysisAsked")));
  };

  return { values, errors, dirty, saving, set, save, finish, analyseAgain, discard };
}
