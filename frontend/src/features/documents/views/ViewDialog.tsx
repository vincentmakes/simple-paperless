import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "@/api/client";
import ResponsiveDialog from "@/components/ResponsiveDialog";
import { useNotify } from "@/hooks/useNotify";
import type { SavedView } from "@/types";
import type { ViewActions } from "./useViewActions";

interface Props {
  open: boolean;
  /** The view to rename, or `null` to save the list as a new one. */
  view: SavedView | null;
  actions: ViewActions;
  onClose: () => void;
}

/** The limit of Paperless-ngx itself. */
const MAX_NAME_LENGTH = 128;

/** Name a new view, or an old one anew. Mount it anew for each use. */
export default function ViewDialog({ open, view, actions, onClose }: Props) {
  const { t } = useTranslation("documents");
  const notify = useNotify();
  const [name, setName] = useState(view?.name ?? "");
  const [nameError, setNameError] = useState<string>();
  /** What is wrong with the list, which no other name would help. */
  const [refusal, setRefusal] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const wanted = name.trim();
    setRefusal(null);
    if (!wanted) return setNameError(t("views.nameRequired"));
    if (wanted.length > MAX_NAME_LENGTH) {
      return setNameError(t("views.nameTooLong", { max: MAX_NAME_LENGTH }));
    }
    setBusy(true);
    try {
      await (view ? actions.rename(view, wanted) : actions.create(wanted));
      notify.success(view ? t("views.renamed") : t("views.saved", { name: wanted }));
      onClose();
    } catch (err) {
      setBusy(false);
      const taken = err instanceof ApiError ? err.fields?.name?.join(" ") : undefined;
      const reason = actions.explain(err);
      setNameError(taken);
      setRefusal(reason);
      if (!taken && !reason) notify.apiError(err);
    }
  };

  return (
    <ResponsiveDialog
      open={open}
      onClose={onClose}
      onSubmit={() => void save()}
      busy={busy}
      title={view ? t("views.renameTitle") : t("views.saveTitle")}
      maxWidth="xs"
      actions={
        <>
          <Button onClick={onClose} disabled={busy}>
            {t("common:actions.cancel")}
          </Button>
          <Button type="submit" variant="contained" loading={busy}>
            {view ? t("views.rename") : t("common:actions.save")}
          </Button>
        </>
      }
    >
      {({ autoFocus }) => (
        <Stack spacing={2}>
          {refusal && <Alert severity="error">{refusal}</Alert>}
          <TextField
            label={t("views.name")}
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setNameError(undefined);
            }}
            autoFocus={autoFocus}
            disabled={busy}
            error={Boolean(nameError)}
            helperText={nameError}
            slotProps={{ htmlInput: { autoComplete: "off" } }}
          />
          {!view && (
            <Typography variant="body2" color="text.secondary">
              {t("views.saveHint")}
            </Typography>
          )}
          {!view && !actions.orderSavable && (
            <Typography variant="body2" color="text.secondary">
              {t("views.orderReplaced")}
            </Typography>
          )}
        </Stack>
      )}
    </ResponsiveDialog>
  );
}
