import Box from "@mui/material/Box";
import Dialog, { type DialogProps } from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import IconButton from "@mui/material/IconButton";
import { useId, type ElementType, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import NotifyHost from "@/hooks/NotifyHost";
import { useFullScreenDialog } from "@/hooks/useFullScreenDialog";
import { iconSize } from "@/theme";
import MaterialSymbol from "./MaterialSymbol";

export interface ResponsiveDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  /**
   * The content. As a function it receives `autoFocus`, to pass to the first
   * field: false on phones, where focusing would open the keyboard at once.
   */
  children: ReactNode | ((context: { fullScreen: boolean; autoFocus: boolean }) => ReactNode);
  /** Buttons at the bottom, the primary one last. */
  actions?: ReactNode;
  /** Makes the dialog a form: Enter submits, the primary button is `type="submit"`. */
  onSubmit?: () => void;
  /** Work is running: the dialog cannot be closed. */
  busy?: boolean;
  maxWidth?: DialogProps["maxWidth"];
}

/** A dialog that covers the whole screen on phones. */
export default function ResponsiveDialog({
  open,
  onClose,
  title,
  children,
  actions,
  onSubmit,
  busy = false,
  maxWidth = "sm",
}: ResponsiveDialogProps) {
  const { t } = useTranslation();
  const fullScreen = useFullScreenDialog();
  const titleId = useId();

  const formProps = onSubmit && {
    component: "form" as ElementType,
    noValidate: true,
    onSubmit: (event: FormEvent) => {
      event.preventDefault();
      // A dialog opened from inside another one is still its React child.
      event.stopPropagation();
      onSubmit();
    },
  };

  return (
    <Dialog
      open={open}
      onClose={busy ? undefined : onClose}
      fullScreen={fullScreen}
      fullWidth
      maxWidth={maxWidth}
      aria-labelledby={titleId}
      slotProps={{ paper: formProps }}
    >
      <Box
        sx={{ display: "flex", alignItems: "center", gap: 1, pr: 1.5, pt: "env(safe-area-inset-top)" }}
      >
        <DialogTitle id={titleId} sx={{ flex: 1, minWidth: 0 }}>
          {title}
        </DialogTitle>
        <IconButton onClick={onClose} disabled={busy} aria-label={t("actions.close")}>
          <MaterialSymbol icon="close" size={iconSize.md} />
        </IconButton>
      </Box>
      {/* The first field's static label sits on its border and needs the room. */}
      <DialogContent sx={{ "&&": { pt: 1 } }}>
        {typeof children === "function"
          ? children({ fullScreen, autoFocus: !fullScreen })
          : children}
      </DialogContent>
      {actions && (
        <DialogActions
          sx={{ px: 3, py: 2, pb: fullScreen ? "calc(16px + env(safe-area-inset-bottom))" : 2.5 }}
        >
          {actions}
        </DialogActions>
      )}
      <NotifyHost open={open} />
    </Dialog>
  );
}
