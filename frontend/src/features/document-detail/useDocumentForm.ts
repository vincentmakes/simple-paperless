import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, ApiError } from "@/api/client";
import { useAuth } from "@/hooks/useAuth";
import { useNotify } from "@/hooks/useNotify";
import { appEvents } from "@/lib/appEvents";
import type { DocumentDetail } from "@/types";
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
  /** What is on its way: `done` is a save that also takes the document out of the inbox. */
  saving: "save" | "done" | null;
  set: <K extends DocumentField>(field: K, value: DocumentValues[K]) => void;
  /**
   * Send the changes. With `done` also without any, and in the same request the document leaves the
   * inbox. Resolves to the stored document; `null` when nothing was saved, which has been said by then.
   */
  save: (options?: { done?: boolean }) => Promise<DocumentDetail | null>;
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
  /** Only what the user touched; everything else follows the document. */
  const [edits, setEdits] = useState<Partial<DocumentValues>>({});
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState<DocumentForm["saving"]>(null);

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

  const save: DocumentForm["save"] = async ({ done = false } = {}) => {
    if (saving || !(dirty || done)) return null;
    const problems = Object.entries(validate(patch, values));
    if (problems.length > 0) {
      setErrors(Object.fromEntries(problems.map(([field, code]) => [field, problemText(code, t)])));
      return null;
    }
    setSaving(done ? "done" : "save");
    try {
      const saved = await api.patch<DocumentDetail>(
        `/documents/${document.id}`,
        done ? { ...patch, remove_inbox_tags: true } : patch,
      );
      // It may have been carried out, but the next user is not to hear of it.
      if (sessionSignal.aborted) return null;
      discard();
      onSaved(saved);
      appEvents.emit("documentsChanged", { ids: [saved.id] });
      if (done) {
        // Only the answer tells: an inbox tag that this very request added stays.
        const { text, left } = doneText(values.tags, saved);
        if (left) notify.success(text);
        else notify.info(text);
      } else notify.success(t("form.saved"));
      return saved;
    } catch (err) {
      if (sessionSignal.aborted) return null;
      const refused = err instanceof ApiError && err.code === "validation_error";
      const { byField, rest } = serverErrors(refused ? err.fields : undefined);
      setErrors(byField);
      if (rest) notify.apiError(err);
      return null;
    } finally {
      setSaving(null);
    }
  };

  return { values, errors, dirty, saving, set, save, discard };
}
