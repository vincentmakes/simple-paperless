import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import EntityPicker, { type EntityKind } from "@/components/EntityPicker";
import ResponsiveDialog from "@/components/ResponsiveDialog";
import TagPicker from "@/components/TagPicker";
import type { BulkAction } from "./useBulkEdit";

interface DialogProps {
  /** How many documents it is about. */
  count: number;
  busy: boolean;
  onSubmit: (action: BulkAction) => void;
  onClose: () => void;
}

interface ActionsProps {
  busy: boolean;
  disabled?: boolean;
  /** Default: "Apply". */
  label?: string;
  onClose: () => void;
}

function Actions({ busy, disabled = false, label, onClose }: ActionsProps) {
  const { t } = useTranslation("documents");
  return (
    <>
      <Button onClick={onClose} disabled={busy}>
        {t("common:actions.cancel")}
      </Button>
      <Button type="submit" variant="contained" loading={busy} disabled={disabled}>
        {label ?? t("bulk.apply")}
      </Button>
    </>
  );
}

export function BulkTagsDialog({ count, busy, onSubmit, onClose }: DialogProps) {
  const { t } = useTranslation("documents");
  const [add, setAdd] = useState<number[]>([]);
  const [remove, setRemove] = useState<number[]>([]);
  const empty = add.length + remove.length === 0;
  const without = (ids: number[], other: number[]) => ids.filter((id) => !other.includes(id));
  return (
    <ResponsiveDialog
      open
      onClose={onClose}
      busy={busy}
      title={t("bulk.tagsTitle", { count })}
      onSubmit={() => {
        if (!empty) onSubmit({ action: "modify_tags", add_tags: add, remove_tags: remove });
      }}
      actions={<Actions busy={busy} disabled={empty} onClose={onClose} />}
    >
      {({ autoFocus }) => (
        <Stack spacing={3}>
          {/* A tag cannot be both: the last choice counts. Each picker brings the relatives of a tag
              along, so what is left of the other list is still whole. */}
          <TagPicker
            label={t("bulk.addTags")}
            value={add}
            autoFocus={autoFocus}
            onChange={(ids) => {
              setAdd(ids);
              setRemove(without(remove, ids));
            }}
          />
          <TagPicker
            label={t("bulk.removeTags")}
            value={remove}
            purpose="remove"
            allowCreate={false}
            onChange={(ids) => {
              setRemove(ids);
              setAdd(without(add, ids));
            }}
          />
        </Stack>
      )}
    </ResponsiveDialog>
  );
}

export function BulkEntityDialog({
  kind,
  count,
  busy,
  onSubmit,
  onClose,
}: DialogProps & { kind: EntityKind }) {
  const { t } = useTranslation("documents");
  const [id, setId] = useState<number | null>(null);
  const { title, hint, removeLabel, action } = {
    correspondents: {
      title: t("bulk.correspondentTitle", { count }),
      hint: t("bulk.correspondentHint"),
      removeLabel: t("bulk.removeCorrespondent"),
      action: { action: "set_correspondent" as const, correspondent: id },
    },
    documentTypes: {
      title: t("bulk.documentTypeTitle", { count }),
      hint: t("bulk.documentTypeHint"),
      removeLabel: t("bulk.removeDocumentType"),
      action: { action: "set_document_type" as const, document_type: id },
    },
    storagePaths: {
      title: t("bulk.storagePathTitle", { count }),
      hint: t("bulk.storagePathHint"),
      removeLabel: t("bulk.removeStoragePath"),
      action: { action: "set_storage_path" as const, storage_path: id },
    },
  }[kind];
  return (
    <ResponsiveDialog
      open
      onClose={onClose}
      busy={busy}
      title={title}
      onSubmit={() => onSubmit(action)}
      actions={
        // Applying "None" takes something away, so the button says so.
        <Actions busy={busy} label={id === null ? removeLabel : undefined} onClose={onClose} />
      }
    >
      {({ autoFocus }) => (
        <>
          <EntityPicker kind={kind} value={id} onChange={setId} autoFocus={autoFocus} />
          <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>
            {hint}
          </Typography>
        </>
      )}
    </ResponsiveDialog>
  );
}
