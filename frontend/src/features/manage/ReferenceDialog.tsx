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
import { useNotify } from "@/hooks/useNotify";
import { REFERENCE_PATHS } from "@/hooks/useReferenceData";
import { appEvents } from "@/lib/appEvents";
import { brand, categoricalColor, radius } from "@/theme";
import type { ReferenceKind, TagInput } from "@/types";
import ColorField from "./ColorField";
import type { ReferenceItem } from "./referenceRows";
import { normalizeColor } from "./tagColor";

interface Props {
  open: boolean;
  kind: ReferenceKind;
  /** The entry to edit, or `null` to create one. */
  item: ReferenceItem | null;
  /** How many there are: a new tag starts with a colour its neighbours lack. */
  count: number;
  onClose: () => void;
}

/** The limit of Paperless-ngx itself. */
const MAX_NAME_LENGTH = 128;

/** Create or edit one entry. Mount it anew for each use. */
export default function ReferenceDialog({ open, kind, item, count, onClose }: Props) {
  const { t } = useTranslation("manage");
  const notify = useNotify();
  const inboxId = useId();
  const tag = item && "color" in item ? item : null;
  const isTag = kind === "tags";

  const [name, setName] = useState(item?.name ?? "");
  const [color, setColor] = useState(() => tag?.color ?? categoricalColor(count));
  const [inbox, setInbox] = useState(tag?.is_inbox_tag ?? false);
  const [errors, setErrors] = useState<{ name?: string; color?: string }>({});
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const body: TagInput = { name: name.trim() };
    const problems: typeof errors = {};
    if (!body.name) problems.name = t("form.nameRequired");
    else if (body.name.length > MAX_NAME_LENGTH) {
      problems.name = t("form.nameTooLong", { max: MAX_NAME_LENGTH });
    }
    if (isTag) {
      const valid = normalizeColor(color);
      if (valid) Object.assign(body, { color: valid, is_inbox_tag: inbox });
      else problems.color = t("form.colorInvalid", { example: brand.primary });
    }
    setErrors(problems);
    if (problems.name || problems.color) return;

    setBusy(true);
    try {
      const path = REFERENCE_PATHS[kind];
      const saved = item
        ? await api.patch<ReferenceItem>(`${path}/${item.id}`, body)
        : await api.post<ReferenceItem>(path, body);
      // The reference data listens to this and loads the list again.
      appEvents.emit("referenceDataChanged", { kind });
      notify.success(
        item ? t("saved", { name: saved.name }) : t("created", { name: saved.name }),
      );
      onClose();
    } catch (err) {
      setBusy(false);
      const fields = err instanceof ApiError ? err.fields : undefined;
      const refused = { name: fields?.name?.join(" "), color: fields?.color?.join(" ") };
      setErrors(refused);
      if (!refused.name && !refused.color) notify.apiError(err);
    }
  };

  const title = {
    tags: item ? t("tags.editTitle") : t("tags.createTitle"),
    correspondents: item ? t("correspondents.editTitle") : t("correspondents.createTitle"),
    documentTypes: item ? t("documentTypes.editTitle") : t("documentTypes.createTitle"),
  }[kind];

  return (
    <ResponsiveDialog
      open={open}
      onClose={onClose}
      onSubmit={() => void save()}
      busy={busy}
      title={title}
      maxWidth="xs"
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
          <TextField
            label={t("form.name")}
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setErrors((current) => ({ ...current, name: undefined }));
            }}
            autoFocus={autoFocus}
            disabled={busy}
            error={Boolean(errors.name)}
            helperText={errors.name}
            slotProps={{ htmlInput: { autoComplete: "off" } }}
          />
          {isTag && (
            <>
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
