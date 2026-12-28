import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, ApiError } from "@/api/client";
import ResponsiveDialog from "@/components/ResponsiveDialog";
import TagChip from "@/components/TagChip";
import TagParentPicker from "@/components/TagParentPicker";
import { useNotify } from "@/hooks/useNotify";
import { REFERENCE_PATHS, useReferenceData, useReferenceName } from "@/hooks/useReferenceData";
import { useTagTree } from "@/hooks/useTagTree";
import { appEvents } from "@/lib/appEvents";
import { listNames } from "@/lib/listNames";
import { joinName, splitFolder, type StoragePathNode } from "@/lib/storagePathTree";
import { brand, categoricalColor, radius } from "@/theme";
import type { ReferenceKind, StoragePath, StoragePathInput, TagInput } from "@/types";
import ColorField from "./ColorField";
import FolderField from "./FolderField";
import PathTemplateField from "./PathTemplateField";
import type { ReferenceItem } from "./referenceRows";
import {
  MAX_NAME_LENGTH,
  renamesInside,
  useNameProblem,
  useRenameStoragePaths,
} from "./storagePathRename";
import { normalizeColor } from "./tagColor";

interface Props {
  open: boolean;
  kind: ReferenceKind;
  /** The entry to edit, or `null` to create one. */
  item: ReferenceItem | null;
  /** The place of the storage path to edit among the folders. */
  node?: StoragePathNode;
  /** Where a new storage path begins. */
  folder?: string;
  /** How many there are: a new tag starts with a colour its neighbours lack. */
  count: number;
  onClose: () => void;
}

/** The limit of Paperless-ngx itself. */
const MAX_PATH_LENGTH = 4000;

type Field = "name" | "folder" | "color" | "path" | "parent";

/** Create or edit one entry. Mount it anew for each use. */
export default function ReferenceDialog({ open, kind, item, node, folder: startIn = "", count, onClose }: Props) {
  const { t, i18n } = useTranslation("manage");
  const notify = useNotify();
  const inboxId = useId();
  const tag = item && "color" in item ? item : null;
  const isTag = kind === "tags";
  const isPath = kind === "storagePaths";

  const before = !isPath
    ? { folder: "", label: item?.name ?? "" }
    : item
      ? splitFolder(item.name)
      : { folder: startIn, label: "" };
  const [folder, setFolder] = useState(before.folder);
  const [name, setName] = useState(before.label);
  const [color, setColor] = useState(() => tag?.color ?? categoricalColor(count));
  const [inbox, setInbox] = useState(tag?.is_inbox_tag ?? false);
  const [parent, setParent] = useState(tag?.parent ?? null);
  const [path, setPath] = useState(item && "path" in item ? item.path : "");
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [busy, setBusy] = useState(false);

  const tree = useTagTree();
  const nameOf = useReferenceName();
  const newParent = parent !== (tag?.parent ?? null);
  // Paperless-ngx puts the tags above on every document at once. That is more than a tag being moved.
  const given =
    tag && newParent && parent !== null && tag.document_count > 0
      ? tree.withAbove([parent]).filter((id) => !tree.above(tag.id).includes(id))
      : [];

  const { storagePaths } = useReferenceData();
  const problemOf = useNameProblem();
  const renameInside = useRenameStoragePaths();
  const named = joinName("", name) !== "";
  // Left alone, a name is sent as it is: "Finance / Bank" too, which would be written differently.
  const sameName = item !== null && folder === before.folder && name === before.label;
  const fullName = sameName ? item.name : !isPath ? name.trim() : named ? joinName(folder, name) : "";
  // What is inside goes along, as in a file manager, unless another storage path is the same folder.
  const takesInside = !sameName && fullName !== item?.name && node?.own.length === 1;

  const save = async () => {
    const body: TagInput & Partial<StoragePathInput> = { name: fullName };
    const inside = isPath && node && body.name && takesInside ? renamesInside(node, body.name) : [];
    const problems: typeof errors = {};
    if (!body.name) problems.name = t("form.nameRequired");
    else if (isPath) {
      if (!sameName) {
        const check = { name: body.name, item: item as StoragePath | null, renames: inside, all: storagePaths, node };
        Object.assign(problems, problemOf({ ...check, folderChanged: folder !== before.folder }));
      }
    } else if (body.name.length > MAX_NAME_LENGTH) {
      problems.name = t("form.nameTooLong", { max: MAX_NAME_LENGTH });
    }
    if (isTag) {
      const valid = normalizeColor(color);
      if (valid) Object.assign(body, { color: valid, is_inbox_tag: inbox, ...(newParent && { parent }) });
      else problems.color = t("form.colorInvalid", { example: brand.primary });
    }
    if (isPath) {
      body.path = path.trim();
      if (!body.path) problems.path = t("form.pathRequired");
      else if (body.path.length > MAX_PATH_LENGTH) {
        problems.path = t("form.nameTooLong", { max: MAX_PATH_LENGTH });
      }
    }
    setErrors(problems);
    if (Object.keys(problems).length > 0) return;

    setBusy(true);
    try {
      const address = REFERENCE_PATHS[kind];
      const saved = item
        ? await api.patch<ReferenceItem>(`${address}/${item.id}`, body)
        : await api.post<ReferenceItem>(address, body);
      if (inside.length > 0) {
        await renameInside(inside, 1);
        onClose();
        return;
      }
      // The reference data listens to this and loads the list again.
      appEvents.emit("referenceDataChanged", { kind });
      if (given.length > 0) appEvents.emit("documentsChanged");
      notify.success(
        item ? t("saved", { name: saved.name }) : t("created", { name: saved.name }),
      );
      onClose();
    } catch (err) {
      setBusy(false);
      const fields = err instanceof ApiError ? err.fields : undefined;
      const refused: typeof errors = {
        name: fields?.name?.join(" "),
        color: fields?.color?.join(" "),
        path: fields?.path?.join(" "),
        parent: fields?.parent?.join(" "),
      };
      setErrors(refused);
      if (!Object.values(refused).some(Boolean)) notify.apiError(err);
    }
  };

  const title = {
    tags: item ? t("tags.editTitle") : t("tags.createTitle"),
    correspondents: item ? t("correspondents.editTitle") : t("correspondents.createTitle"),
    documentTypes: item ? t("documentTypes.editTitle") : t("documentTypes.createTitle"),
    storagePaths: item ? t("storagePaths.editTitle") : t("storagePaths.createTitle"),
  }[kind];

  return (
    <ResponsiveDialog
      open={open}
      onClose={onClose}
      onSubmit={() => void save()}
      busy={busy}
      title={title}
      maxWidth={isPath ? "sm" : "xs"}
      actions={
        <>
          <Button onClick={onClose} disabled={busy}>
            {t("common:actions.cancel")}
          </Button>
          <Button type="submit" variant="contained" loading={busy}>
            {item ? t("form.save") : t("form.create")}
          </Button>
        </>
      }
    >
      {({ autoFocus }) => (
        <Stack spacing={2.5}>
          {isPath && (
            <FolderField
              value={folder}
              onChange={(value) => {
                setFolder(value);
                setErrors((current) => ({ ...current, folder: undefined, name: undefined }));
              }}
              node={node}
              savedAs={fullName}
              moves={takesInside ? "inside" : undefined}
              error={errors.folder}
              disabled={busy}
            />
          )}
          <TextField
            label={t("form.name")}
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setErrors((current) => ({ ...current, folder: undefined, name: undefined }));
            }}
            autoFocus={autoFocus}
            disabled={busy}
            error={Boolean(errors.name)}
            helperText={errors.name}
            slotProps={{ htmlInput: { autoComplete: "off" } }}
          />
          {isPath && (
            <PathTemplateField
              value={path}
              onChange={(value) => {
                setPath(value);
                setErrors((current) => ({ ...current, path: undefined }));
              }}
              error={errors.path}
              disabled={busy}
            />
          )}
          {isTag && (
            <>
              <TagParentPicker
                tagId={tag?.id ?? null}
                value={parent}
                onChange={(id) => {
                  setParent(id);
                  setErrors((current) => ({ ...current, parent: undefined }));
                }}
                disabled={busy}
                error={Boolean(errors.parent)}
                helperText={
                  errors.parent ??
                  (given.length > 0
                    ? t("form.parentAdded", {
                        count: tag?.document_count,
                        names: listNames(
                          given.map((id) => nameOf("tags", id) ?? ""),
                          i18n.resolvedLanguage,
                        ),
                      })
                    : t("form.parentHint"))
                }
              />
              <ColorField
                value={color}
                onChange={(value) => {
                  setColor(value);
                  setErrors((current) => ({ ...current, color: undefined }));
                }}
                error={errors.color}
                disabled={busy}
              />
              <Box
                sx={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 2,
                  minHeight: 52,
                  px: 2,
                  bgcolor: "action.hover",
                  borderRadius: `${radius.control}px`,
                }}
              >
                <Typography variant="body2" color="text.secondary">
                  {t("form.preview")}
                </Typography>
                <Box data-testid="tag-preview" sx={{ minWidth: 0 }}>
                  <TagChip
                    size="medium"
                    tag={{
                      name: name.trim() || t("form.previewName"),
                      color: normalizeColor(color) ?? "",
                    }}
                  />
                </Box>
              </Box>
              <Box sx={{ display: "flex", alignItems: "center", gap: 2 }}>
                <Box component="label" htmlFor={inboxId} sx={{ flex: 1, cursor: "pointer" }}>
                  <Typography variant="body2" sx={{ fontWeight: 500 }}>
                    {t("form.inbox")}
                  </Typography>
                  <Typography
                    id={`${inboxId}-hint`}
                    variant="caption"
                    component="p"
                    color="text.secondary"
                    sx={{ lineHeight: 1.45 }}
                  >
                    {t("form.inboxHint")}
                  </Typography>
                </Box>
                <Switch
                  id={inboxId}
                  checked={inbox}
                  disabled={busy}
                  onChange={(event) => setInbox(event.target.checked)}
                  slotProps={{
                    input: { "aria-label": t("form.inbox"), "aria-describedby": `${inboxId}-hint` },
                  }}
                />
              </Box>
            </>
          )}
        </Stack>
      )}
    </ResponsiveDialog>
  );
}
