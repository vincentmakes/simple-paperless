import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogContentText from "@mui/material/DialogContentText";
import DialogTitle from "@mui/material/DialogTitle";
import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import NotifyHost from "@/hooks/NotifyHost";

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  body: ReactNode;
  /** Name the action ("Delete"), not "OK". */
  confirmLabel?: string;
  /** Default "Cancel". */
  cancelLabel?: string;
  destructive?: boolean;
  /**
   * Off for a dialog that nobody asked for: a key pressed in the field below
   * must not answer it.
   */
  focusButton?: boolean;
  /** The action is running: no second click, no closing. */
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export default function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  cancelLabel,
  destructive = false,
  focusButton = true,
  busy = false,
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <Dialog
      open={open}
      onClose={busy ? undefined : onClose}
      maxWidth="xs"
      fullWidth
      slotProps={{ paper: { role: "alertdialog" } }}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-body`}
    >
      <DialogTitle id={`${id}-title`}>{title}</DialogTitle>
      <DialogContent>
        <DialogContentText id={`${id}-body`} component="div">
          {body}
        </DialogContentText>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        {/* Enter must not destroy anything by accident. */}
        <Button onClick={onClose} disabled={busy} autoFocus={focusButton && destructive}>
          {cancelLabel ?? t("actions.cancel")}
        </Button>
        <Button
          variant="contained"
          color={destructive ? "error" : "primary"}
          onClick={onConfirm}
          loading={busy}
          autoFocus={focusButton && !destructive}
        >
          {confirmLabel ?? (destructive ? t("actions.delete") : t("actions.confirm"))}
        </Button>
      </DialogActions>
      <NotifyHost open={open} />
    </Dialog>
  );
}
