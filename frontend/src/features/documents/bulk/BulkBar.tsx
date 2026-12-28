import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import Paper from "@mui/material/Paper";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import ConfirmDialog from "@/components/ConfirmDialog";
import MaterialSymbol, { type IconName } from "@/components/MaterialSymbol";
import { useAuth } from "@/hooks/useAuth";
import { useIsPhone } from "@/hooks/useViewport";
import { iconSize, layout, radius } from "@/theme";
import type { Permission } from "@/types";
import { BulkEntityDialog, BulkTagsDialog } from "./BulkDialogs";
import type { BulkAction, BulkEdit } from "./useBulkEdit";

type DialogName = "tags" | "correspondent" | "documentType" | "storagePath" | "delete";

export interface BulkBarProps {
  ids: readonly number[];
  bulk: BulkEdit;
  /** Clear the selection; on a phone also leave selection mode. */
  onClear: () => void;
  /** Pixels at the end of the list that something else covers. Not on phones. */
  insetEnd?: number;
}

/** What can be done with the selected documents, and the dialogs for it. */
export default function BulkBar({ ids, bulk, onClear, insetEnd = 0 }: BulkBarProps) {
  const { t } = useTranslation("documents");
  const { can } = useAuth();
  const isPhone = useIsPhone();
  const [dialog, setDialog] = useState<DialogName | null>(null);
  const count = ids.length;
  const close = () => setDialog(null);
  const submit = async (action: BulkAction) => {
    if (!(await bulk.run(ids, action))) return;
    close();
    onClear();
  };
  const dialogProps = { count, busy: bulk.busy, onSubmit: (a: BulkAction) => void submit(a), onClose: close };

  const change: { name: DialogName; icon: IconName; label: string; needs: Permission }[] = [
    { name: "tags", icon: "sell", label: t("bulk.tags"), needs: "view_tag" },
    { name: "correspondent", icon: "person", label: t("bulk.correspondent"), needs: "view_correspondent" },
    { name: "documentType", icon: "description", label: t("bulk.documentType"), needs: "view_documenttype" },
    { name: "storagePath", icon: "folder", label: t("bulk.storagePath"), needs: "view_storagepath" },
  ];
  const actions = [
    ...(can("change_document") ? change.filter(({ needs }) => can(needs)) : []),
    ...(can("delete_document")
      ? [{ name: "delete" as const, icon: "delete" as const, label: t("bulk.delete") }]
      : []),
  ];
  const Bar = isPhone ? PhoneBar : DesktopBar;
  return (
    <>
      <Bar
        title={t("bulk.selected", { count })}
        clearLabel={t("bulk.clear")}
        onClear={onClear}
        insetEnd={insetEnd}
        disabled={count === 0}
        actions={actions.map((action) => ({ ...action, onClick: () => setDialog(action.name) }))}
      />
      {dialog === "tags" && <BulkTagsDialog {...dialogProps} />}
      {dialog === "correspondent" && <BulkEntityDialog kind="correspondents" {...dialogProps} />}
      {dialog === "documentType" && <BulkEntityDialog kind="documentTypes" {...dialogProps} />}
      {dialog === "storagePath" && <BulkEntityDialog kind="storagePaths" {...dialogProps} />}
      <ConfirmDialog
        open={dialog === "delete"}
        destructive
        title={t("bulk.deleteTitle", { count })}
        body={t("bulk.deleteBody", { count })}
        busy={bulk.busy}
        onConfirm={() => void submit({ action: "delete" })}
        onClose={close}
      />
    </>
  );
}

interface BarProps {
  title: string;
  clearLabel: string;
  onClear: () => void;
  insetEnd: number;
  disabled: boolean;
  actions: { name: DialogName; icon: IconName; label: string; onClick: () => void }[];
}

/**
 * Floats over the lower edge of the list, so nothing moves when it appears, and
 * over the preview, a drawer, where the list has no room for it.
 */
function DesktopBar({ title, clearLabel, onClear, insetEnd, actions }: BarProps) {
  return (
    <Box
      sx={(theme) => ({
        position: "absolute",
        left: 0,
        right: insetEnd,
        bottom: 16,
        display: "grid",
        justifyItems: "center",
        px: 2,
        pointerEvents: "none",
        zIndex: theme.zIndex.drawer + 1,
        containerType: "inline-size",
      })}
    >
      <Paper
        role="toolbar"
        aria-label={title}
        elevation={8}
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 0.5,
          maxWidth: "100%",
          p: 0.75,
          pl: 2,
          pointerEvents: "auto",
          border: 1,
          borderColor: "divider",
          borderRadius: `${radius.surface}px`,
        }}
      >
        <Typography noWrap role="status" sx={{ fontSize: 14, fontWeight: 600, mr: 0.5 }}>
          {title}
        </Typography>
        <Divider orientation="vertical" flexItem sx={{ mx: 0.5, my: 0.5 }} />
        {actions.map(({ name, icon, label, onClick }) => (
          <Button
            key={name}
            color={name === "delete" ? "error" : "inherit"}
            onClick={onClick}
            startIcon={<MaterialSymbol icon={icon} size={iconSize.sm} />}
            aria-label={label}
            title={label}
            sx={{
              whiteSpace: "nowrap",
              px: 1.25,
              // Beside an open filter panel there is no room for the words.
              "@container (max-width: 700px)": {
                minWidth: 40,
                "& .MuiButton-startIcon": { mx: 0 },
                "& [data-label]": { display: "none" },
              },
            }}
          >
            <span data-label>{label}</span>
          </Button>
        ))}
        <Tooltip title={clearLabel}>
          <IconButton size="small" aria-label={clearLabel} onClick={onClear} sx={{ ml: 0.5 }}>
            <MaterialSymbol icon="close" size={iconSize.md} />
          </IconButton>
        </Tooltip>
      </Paper>
    </Box>
  );
}

/** Docked under the list, above the navigation. It takes the place of the upload button. */
function PhoneBar({ title, clearLabel, onClear, disabled, actions }: BarProps) {
  return (
    <Paper
      square
      role="toolbar"
      aria-label={title}
      elevation={8}
      sx={(theme) => ({
        position: "relative",
        zIndex: theme.zIndex.fab + 1,
        flexShrink: 0,
        borderTop: 1,
        borderColor: "divider",
      })}
    >
      <Box sx={{ display: "flex", alignItems: "center", pl: 2, pr: 0.5 }}>
        <Typography role="status" sx={{ flex: 1, fontWeight: 600, fontSize: 15 }}>
          {title}
        </Typography>
        <IconButton aria-label={clearLabel} onClick={onClear}>
          <MaterialSymbol icon="close" size={iconSize.md} />
        </IconButton>
      </Box>
      <Box sx={{ display: "flex", px: 0.5, pb: 0.75 }}>
        {actions.map(({ name, icon, label, onClick }) => (
          <ButtonBase
            key={name}
            disabled={disabled}
            onClick={onClick}
            sx={{
              flex: "1 1 0",
              minWidth: 0,
              minHeight: layout.touchTarget + 4,
              flexDirection: "column",
              gap: 0.375,
              borderRadius: 1,
              color: name === "delete" ? "error.main" : "text.primary",
              "&.Mui-disabled": { opacity: 0.4 },
            }}
          >
            <MaterialSymbol icon={icon} size={iconSize.lg - 2} />
            <Typography component="span" noWrap sx={{ fontSize: 11.5, fontWeight: 500, maxWidth: "100%" }}>
              {label}
            </Typography>
          </ButtonBase>
        ))}
      </Box>
    </Paper>
  );
}
