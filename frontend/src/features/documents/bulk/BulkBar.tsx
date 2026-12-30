import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import CircularProgress from "@mui/material/CircularProgress";
import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import Paper from "@mui/material/Paper";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import ConfirmDialog from "@/components/ConfirmDialog";
import MaterialSymbol, { type IconName } from "@/components/MaterialSymbol";
import { REMOVE_FROM_INBOX_ICON } from "@/features/document-detail/removeFromInboxIcon";
import { messagesAbove } from "@/hooks/messagesAbove";
import { useAuth } from "@/hooks/useAuth";
import { useReferenceName } from "@/hooks/useReferenceData";
import { useInboxTagIds, useTagTree } from "@/hooks/useTagTree";
import { useIsPhone } from "@/hooks/useViewport";
import { listNames } from "@/lib/listNames";
import { iconSize, layout, radius } from "@/theme";
import type { DocumentRow, Permission } from "@/types";
import { BulkEntityDialog, BulkTagsDialog } from "./BulkDialogs";
import { barWidths } from "./barWidths";
import type { BulkAction, BulkEdit } from "./useBulkEdit";

/** The one action without a dialog. */
const INBOX = "inbox";
type DialogName = "tags" | "correspondent" | "documentType" | "storagePath" | "delete";

export interface BulkBarProps {
  ids: readonly number[];
  /** Those of them that can be taken out of the inbox. Without any, that is not offered. */
  inInbox: readonly DocumentRow[];
  bulk: BulkEdit;
  /** Clear the selection; on a phone also leave selection mode. */
  onClear: () => void;
  /** These documents are changed: they need not be selected any more. */
  onFinished: (ids: readonly number[]) => void;
  /** Pixels at the end of the list that something else covers. Not on phones. */
  insetEnd?: number;
  /** An open document hides the list, and the bar with it. */
  covered?: boolean;
}

/** What can be done with the selected documents, and the dialogs for it. */
export default function BulkBar({
  ids,
  inInbox,
  bulk,
  onClear,
  onFinished,
  insetEnd = 0,
  covered = false,
}: BulkBarProps) {
  const { t, i18n } = useTranslation("documents");
  const { can } = useAuth();
  const isPhone = useIsPhone();
  const [dialog, setDialog] = useState<DialogName | null>(null);
  const count = ids.length;
  const close = () => setDialog(null);
  const submit = async (action: BulkAction) => {
    if (!(await bulk.run(ids, action))) return;
    close();
    onFinished(ids);
  };

  const inboxTagIds = useInboxTagIds();
  const tree = useTagTree();
  const nameOf = useReferenceName();
  /** Without a dialog: nothing is to be chosen, and the tag can be given back. */
  const takeOutOfInbox = async () => {
    // The others have nothing to lose, and are not to be counted as changed.
    const finished = inInbox.map(({ id }) => id);
    // Paperless-ngx takes the tags below an inbox tag off by itself, and the user is to hear of it.
    const along = new Set(
      inInbox.flatMap(({ tags }) => tree.goneWithInbox(tags, []).filter((id) => !inboxTagIds.includes(id))),
    );
    const names = listNames(
      tree.sort([...along]).map((id) => nameOf("tags", id) ?? ""),
      i18n.resolvedLanguage,
    );
    const action = { action: "modify_tags" as const, add_tags: [], remove_tags: [...inboxTagIds] };
    const said = (n: number) =>
      along.size > 0
        ? t("bulk.outOfInboxWithBelow", { count: n, names })
        : t("bulk.outOfInbox", { count: n });
    if (await bulk.run(finished, action, { name: INBOX, said })) onFinished(finished);
  };
  const dialogProps = { count, busy: bulk.busy, onSubmit: (a: BulkAction) => void submit(a), onClose: close };

  const change: { name: DialogName; icon: IconName; label: string; needs: Permission }[] = [
    { name: "tags", icon: "sell", label: t("bulk.tags"), needs: "view_tag" },
    { name: "correspondent", icon: "person", label: t("bulk.correspondent"), needs: "view_correspondent" },
    { name: "documentType", icon: "description", label: t("bulk.documentType"), needs: "view_documenttype" },
    { name: "storagePath", icon: "folder", label: t("bulk.storagePath"), needs: "view_storagepath" },
  ];
  const opens = (name: DialogName) => () => setDialog(name);
  const actions: BarAction[] = [
    ...(inInbox.length > 0
      ? [{
          name: INBOX,
          icon: REMOVE_FROM_INBOX_ICON,
          label: t("bulk.inbox"),
          description: t("bulk.inboxLabel"),
          loading: bulk.running === INBOX,
          onClick: () => void takeOutOfInbox(),
        } as const]
      : []),
    ...(can("change_document") ? change.filter(({ needs }) => can(needs)) : []).map(
      ({ name, icon, label }) => ({ name, icon, label, onClick: opens(name) }),
    ),
    ...(can("delete_document")
      ? [{
          name: "delete" as const,
          icon: "delete" as const,
          label: t("bulk.delete"),
          onClick: opens("delete"),
        }]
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
        covered={covered}
        disabled={count === 0 || bulk.busy}
        actions={actions}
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

interface BarAction {
  name: DialogName | typeof INBOX;
  icon: IconName;
  label: string;
  /** What it does, where the label alone does not say it. */
  description?: string;
  /** This very change is on its way. */
  loading?: boolean;
  onClick: () => void;
}

interface BarProps {
  title: string;
  clearLabel: string;
  onClear: () => void;
  insetEnd: number;
  covered: boolean;
  disabled: boolean;
  actions: BarAction[];
}

/** One word for the theme's colour of an action that is unlike the others. */
const toneOf = (name: BarAction["name"]) =>
  name === "delete" ? "error" : name === INBOX ? "success" : null;

/**
 * Floats over the lower edge of the list, so nothing moves when it appears, and
 * over the preview, a drawer, where the list has no room for it.
 */
function DesktopBar({ title, clearLabel, onClear, insetEnd, covered, disabled, actions }: BarProps) {
  const { iconsOnlyUpTo } = barWidths(actions.some(({ name }) => name === INBOX));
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
        ref={covered ? null : messagesAbove}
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
        {actions.map(({ name, icon, label, description = label, loading, onClick }) => (
          <Button
            key={name}
            loading={loading}
            aria-busy={loading}
            disabled={disabled}
            color={toneOf(name) ?? "inherit"}
            onClick={onClick}
            startIcon={<MaterialSymbol icon={icon} size={iconSize.sm} />}
            aria-label={description}
            title={description}
            sx={{
              whiteSpace: "nowrap",
              px: 1.25,
              // Beside an open filter panel there is no room for the words.
              [`@container (max-width: ${iconsOnlyUpTo}px)`]: {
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
function PhoneBar({ title, clearLabel, onClear, covered, disabled, actions }: BarProps) {
  return (
    <Paper
      ref={covered ? null : messagesAbove}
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
      <Box sx={{ display: "flex", px: 0.25, pb: 0.75 }}>
        {actions.map(({ name, icon, label, description, loading, onClick }) => (
          <ButtonBase
            key={name}
            aria-label={description}
            aria-busy={loading}
            disabled={disabled}
            onClick={onClick}
            sx={{
              // By the length of the word: in six equal parts the longer ones would be cut off.
              flex: "1 1 auto",
              minWidth: layout.touchTarget,
              minHeight: layout.touchTarget + 4,
              flexDirection: "column",
              gap: 0.375,
              borderRadius: 1,
              color: toneOf(name) ? `${toneOf(name)}.main` : "text.primary",
              "&.Mui-disabled": { opacity: loading ? 1 : 0.4 },
            }}
          >
            {loading ? (
              <CircularProgress color="inherit" size={iconSize.lg - 2} />
            ) : (
              <MaterialSymbol icon={icon} size={iconSize.lg - 2} />
            )}
            <Typography component="span" noWrap sx={{ fontSize: 11.5, fontWeight: 500, maxWidth: "100%" }}>
              {label}
            </Typography>
          </ButtonBase>
        ))}
      </Box>
    </Paper>
  );
}
