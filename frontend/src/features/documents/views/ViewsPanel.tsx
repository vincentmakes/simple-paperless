import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Link from "@mui/material/Link";
import Typography from "@mui/material/Typography";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "@/api/client";
import ConfirmDialog from "@/components/ConfirmDialog";
import EmptyState from "@/components/EmptyState";
import ErrorState from "@/components/ErrorState";
import LoadingState from "@/components/LoadingState";
import MaterialSymbol from "@/components/MaterialSymbol";
import { useAuth, useBootstrap } from "@/hooks/useAuth";
import { useNotify } from "@/hooks/useNotify";
import { iconSize, layout } from "@/theme";
import type { SavedView } from "@/types";
import type { SavedViewList } from "./useSavedViews";
import type { ViewActions } from "./useViewActions";
import ViewDialog from "./ViewDialog";
import ViewRow from "./ViewRow";

export interface ViewsPanelProps {
  list: SavedViewList;
  actions: ViewActions;
  /** A view was opened; the sheet of a phone closes then. */
  onApplied?: () => void;
}

/** So that the text of the first button is in line with what is above it. */
const tight = { minWidth: 0 } as const;

/** The saved views, and what can be done with them. The same beside the list and on a phone. */
export default function ViewsPanel({ list, actions, onApplied }: ViewsPanelProps) {
  const { t } = useTranslation("documents");
  const { can } = useAuth();
  const { user, paperless } = useBootstrap();
  const notify = useNotify();
  const { views, error, refetch } = list;
  const { active, changed } = actions;
  // What a dialog is about stays while the dialog fades out.
  const [naming, setNaming] = useState({ open: false, view: null as SavedView | null, use: 0 });
  const [deleting, setDeleting] = useState({ open: false, view: null as SavedView | null });
  const [busy, setBusy] = useState(false);

  const mayChange = (view: SavedView) => can("change_savedview") && view.user_can_change;
  const openNaming = (view: SavedView | null) =>
    setNaming(({ use }) => ({ open: true, view, use: use + 1 }));
  const apply = (view: SavedView) => {
    actions.apply(view);
    onApplied?.();
  };
  const update = async () => {
    try {
      await actions.update();
      notify.success(t("views.updated"));
    } catch (err) {
      const reason = actions.explain(err);
      if (reason) notify.error(reason);
      else notify.apiError(err);
    }
  };
  const setDefault = async (view: SavedView | null) => {
    try {
      await actions.setDefault(view);
      const message = view ? t("views.startSet", { name: view.name }) : t("views.startCleared");
      // Only the last choice counts.
      notify.success(message, { key: "defaultView" });
    } catch (err) {
      // The view is theirs to open: what they may not do is store a setting, which "no permission" would not tell.
      const refused = err instanceof ApiError && err.code === "permission_denied";
      if (refused) notify.error(t("views.startNotStored"), { key: "defaultView" });
      else notify.apiError(err);
    }
  };
  const remove = async () => {
    const { view } = deleting;
    if (!view) return;
    setBusy(true);
    try {
      await actions.remove(view);
      notify.success(t("views.deleted", { name: view.name }));
      setDeleting({ open: false, view });
    } catch (err) {
      notify.apiError(err);
    } finally {
      setBusy(false);
    }
  };

  const saveButton = can("add_savedview") && (
    <Button
      variant="outlined"
      fullWidth
      onClick={() => openNaming(null)}
      startIcon={<MaterialSymbol icon="add" size={iconSize.sm} />}
    >
      {t("views.save")}
    </Button>
  );

  const details = (view: SavedView) => {
    const partly = view.unsupported > 0;
    if (!changed && !partly) return null;
    return (
      <Box sx={{ pl: 4.25, pr: 1, pb: 1, display: "grid", gap: 1, fontSize: 13, color: "text.secondary" }}>
        {changed && (
          <Box>
            <Typography role="status" sx={{ fontSize: 13 }}>
              {t("views.changedHint")}
              {actions.orderLost && ` ${t("views.orderKept")}`}
            </Typography>
            <Box sx={{ display: "flex", gap: 0.5, ml: -0.625 }}>
              {mayChange(view) && actions.updatable && (
                <Button size="small" sx={tight} loading={actions.updating} onClick={() => void update()}>
                  {t("views.update")}
                </Button>
              )}
              <Button size="small" sx={tight} disabled={actions.updating} onClick={() => apply(view)}>
                {t("views.reset")}
              </Button>
            </Box>
          </Box>
        )}
        {partly && (
          <Box>
            {t("views.partlyHint", { count: view.unsupported })}
            {mayChange(view) && ` ${t("views.partlyKept")}`}
            <Link
              href={`${paperless.url.replace(/\/+$/, "")}/view/${view.id}`}
              target="_blank"
              rel="noopener noreferrer"
              sx={{
                display: "flex",
                width: "fit-content",
                alignItems: "center",
                gap: 0.5,
                minHeight: { xs: layout.touchTarget, sm: 28 },
                fontWeight: 600,
              }}
            >
              <MaterialSymbol icon="open_in_new" size={iconSize.xs} />
              {t("views.openInPaperless")}
            </Link>
          </Box>
        )}
      </Box>
    );
  };

  const content = () => {
    if (!views) return error ? <ErrorState error={error} onRetry={refetch} /> : <LoadingState />;
    if (views.length === 0) {
      return (
        <EmptyState
          icon="bookmark"
          title={t("views.emptyTitle")}
          hint={saveButton ? t("views.emptyHint") : t("views.emptyHintReadOnly")}
          action={saveButton}
        />
      );
    }
    return (
      <Box sx={{ p: 1 }}>
        {saveButton && <Box sx={{ px: 1, pt: 0.5, pb: 1.5 }}>{saveButton}</Box>}
        <Box
          component="ul"
          aria-label={t("views.list")}
          sx={{ m: 0, p: 0, listStyle: "none", display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 0.25 }}
        >
          {views.map((view) => {
            const isActive = view.id === active?.id;
            const editable = mayChange(view);
            return (
              <ViewRow
                key={view.id}
                view={view}
                active={isActive}
                shared={view.owner !== null && view.owner !== user.id}
                onApply={() => apply(view)}
                onToggleDefault={() => void setDefault(view.is_default ? null : view)}
                onUpdate={isActive && editable ? () => void update() : undefined}
                onRename={editable ? () => openNaming(view) : undefined}
                onDelete={
                  can("delete_savedview") && view.user_can_change
                    ? () => setDeleting({ open: true, view })
                    : undefined
                }
              >
                {isActive && details(view)}
              </ViewRow>
            );
          })}
        </Box>
      </Box>
    );
  };

  return (
    <>
      {content()}
      <ViewDialog
        key={naming.use}
        open={naming.open}
        view={naming.view}
        actions={actions}
        onClose={() => setNaming((current) => ({ ...current, open: false }))}
      />
      <ConfirmDialog
        open={deleting.open}
        destructive
        busy={busy}
        title={t("views.deleteTitle", { name: deleting.view?.name })}
        body={t("views.deleteBody")}
        onConfirm={() => void remove()}
        onClose={() => setDeleting((current) => ({ ...current, open: false }))}
      />
    </>
  );
}
