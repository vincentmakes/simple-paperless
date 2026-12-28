import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import ResponsiveDialog from "@/components/ResponsiveDialog";
import { useReferenceData } from "@/hooks/useReferenceData";
import { joinName, splitFolder, type StoragePathNode } from "@/lib/storagePathTree";
import FolderField from "./FolderField";
import { renamesInside, useNameProblem, useRenameStoragePaths } from "./storagePathRename";

interface Props {
  open: boolean;
  /** A folder that is no storage path itself. */
  node: StoragePathNode;
  onClose: () => void;
}

/** Rename or move a folder, which is to rename every storage path in it. Mount it anew for each use. */
export default function FolderDialog({ open, node, onClose }: Props) {
  const { t } = useTranslation("manage");
  const { storagePaths } = useReferenceData();
  const problemOf = useNameProblem();
  const rename = useRenameStoragePaths();
  const before = splitFolder(node.fullName);
  const [folder, setFolder] = useState(before.folder);
  const [name, setName] = useState(before.label);
  const [errors, setErrors] = useState<{ name?: string; folder?: string }>({});
  const [busy, setBusy] = useState(false);
  const named = joinName("", name) !== "";
  const newName = named ? joinName(folder, name) : "";

  const save = async () => {
    // Names are written anew on the way ("Finance / Bank" becomes "Finance/Bank"): not for nothing.
    if (newName === node.fullName) return onClose();
    const renames = named ? renamesInside(node, newName) : [];
    const problems = named
      ? problemOf({ name: newName, renames, all: storagePaths, node, folderChanged: folder !== before.folder })
      : { name: t("form.nameRequired") };
    setErrors(problems);
    if (problems.name || problems.folder) return;
    setBusy(true);
    if (renames.length > 0) await rename(renames);
    onClose();
  };

  return (
    <ResponsiveDialog
      open={open}
      onClose={onClose}
      onSubmit={() => void save()}
      busy={busy}
      title={t("storagePaths.renameTitle")}
      actions={
        <>
          <Button onClick={onClose} disabled={busy}>
            {t("common:actions.cancel")}
          </Button>
          <Button type="submit" variant="contained" loading={busy}>
            {t("form.save")}
          </Button>
        </>
      }
    >
      {({ autoFocus }) => (
        <Stack spacing={2.5}>
          <FolderField
            value={folder}
            onChange={(value) => {
              setFolder(value);
              setErrors({});
            }}
            node={node}
            savedAs={newName}
            moves="folder"
            error={errors.folder}
            disabled={busy}
          />
          <TextField
            label={t("form.name")}
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setErrors({});
            }}
            autoFocus={autoFocus}
            disabled={busy}
            error={Boolean(errors.name)}
            helperText={errors.name}
            slotProps={{ htmlInput: { autoComplete: "off" } }}
          />
        </Stack>
      )}
    </ResponsiveDialog>
  );
}
