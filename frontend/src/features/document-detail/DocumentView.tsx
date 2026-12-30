import Box from "@mui/material/Box";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import { useTheme } from "@mui/material/styles";
import useMediaQuery from "@mui/material/useMediaQuery";
import { useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "@/api/client";
import ConfirmDialog from "@/components/ConfirmDialog";
import FilePreview from "@/components/filePreview/FilePreview";
import { previewKind } from "@/components/filePreview/previewKind";
import { NextDocumentContext } from "@/features/documents/nextDocumentContext";
import { useRotation } from "@/features/documents/rotateContext";
import { useDocumentNavigation } from "@/features/documents/useDocumentNavigation";
import { useAuth } from "@/hooks/useAuth";
import { useNotify } from "@/hooks/useNotify";
import { useLookUpDocuments } from "@/hooks/useReferenceData";
import { useInboxTagIds, useRescanTagId } from "@/hooks/useTagTree";
import { useIsPhone } from "@/hooks/useViewport";
import { appEvents } from "@/lib/appEvents";
import { documentFileUrl } from "@/lib/documentFileUrl";
import { isInInbox } from "@/lib/tagTree";
import type { DocumentDetail } from "@/types";
import DetailsPanel from "./DetailsPanel";
import DocumentHeader from "./DocumentHeader";
import SaveBar from "./SaveBar";
import TextPanel from "./TextPanel";
import { useDocumentForm } from "./useDocumentForm";
import { useUnsavedGuard } from "./useUnsavedGuard";

/** Below this there is no room for the preview beside the details. */
const SPLIT_MIN_WIDTH = 760;

type TabName = "preview" | "details" | "text";

interface Props {
  /** The newest that is known of it. */
  document: DocumentDetail;
  onNews: (document: DocumentDetail) => void;
}

/** One loaded document: preview, details and text. Mount it per document. */
export default function DocumentView({ document: latest, onNews }: Props) {
  const { t } = useTranslation("detail");
  const { can } = useAuth();
  const form = useDocumentForm(latest, onNews);
  const { document } = form;
  const notify = useNotify();
  const isPhone = useIsPhone();
  const split = useMediaQuery(useTheme().breakpoints.up(SPLIT_MIN_WIDTH), { noSsr: true });
  useLookUpDocuments(useMemo(() => [document], [document]));
  const { openDocument, closeDocument } = useDocumentNavigation();
  const { nextAfter } = useContext(NextDocumentContext);
  const id = useId();

  const [chosen, setChosen] = useState<TabName>("preview");
  // Beside the preview there are only two tabs.
  const tab = split && chosen === "preview" ? "details" : chosen;

  const canChange = can("change_document") && document.user_can_change;
  const canDelete = can("delete_document") && document.user_can_change;
  const guard = useUnsavedGuard(form.dirty);

  const inboxTagIds = useInboxTagIds();
  const canFinish = canChange && isInInbox(document.tags, inboxTagIds);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const finish = async () => {
    // Before the request: afterwards the row may have left the list.
    const next = nextAfter(document.id);
    const saved = await form.finish();
    // Whoever has gone somewhere else meanwhile stays there.
    if (!saved || !mounted.current) return;
    // It is still in the inbox, as the message says: what keeps it in the inbox is on this page.
    if (isInInbox(saved.tags, inboxTagIds)) return;
    if (next === null) closeDocument();
    else openDocument(next);
  };

  const rescanTagId = useRescanTagId();
  const analysis = () => {
    if (rescanTagId === null || !canChange) return undefined;
    if (document.tags.includes(rescanTagId)) return "waiting";
    return () => void form.analyseAgain(rescanTagId);
  };
  const saveBar = (
    <SaveBar
      form={form}
      onDone={canFinish ? () => void finish() : undefined}
      analysis={analysis()}
    />
  );
  const rotation = useRotation(document);

  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const remove = async () => {
    setDeleting(true);
    try {
      await api.delete(`/documents/${document.id}`);
    } catch (err) {
      setDeleting(false);
      notify.apiError(err);
      return;
    }
    guard.release();
    notify.success(t("delete.done"));
    appEvents.emit("documentsChanged", { ids: [document.id], deleted: true });
    closeDocument();
  };

  // A refused field may be on a tab that is not in view.
  const hasErrors = Object.values(form.errors).some(Boolean);
  useEffect(() => {
    if (hasErrors) setChosen("details");
  }, [hasErrors]);

  // Each tab starts at its top.
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    panel.current?.scrollTo?.({ top: 0 });
  }, [tab]);

  const preview = (
    <FilePreview
      kind={previewKind(document)}
      url={documentFileUrl(document, "preview")}
      downloadUrl={documentFileUrl(document, "download")}
      title={document.title}
      rotation={rotation}
    />
  );
  const tabs = (
    <Tabs
      value={tab}
      onChange={(_, next: TabName) => setChosen(next)}
      variant={split ? "standard" : "fullWidth"}
      aria-label={t("tabs.label")}
      sx={{
        flexShrink: 0,
        minHeight: 44,
        px: split ? 1.5 : 0,
        bgcolor: "background.paper",
        borderBottom: 1,
        borderColor: "divider",
        "& .MuiTab-root": { minHeight: 44 },
      }}
    >
      {(split ? (["details", "text"] as const) : (["preview", "details", "text"] as const)).map(
        (name) => (
          <Tab
            key={name}
            value={name}
            id={`${id}-tab-${name}`}
            aria-controls={`${id}-panel-${name}`}
            label={
              { preview: t("tabs.preview"), details: t("tabs.details"), text: t("tabs.text") }[name]
            }
          />
        ),
      )}
    </Tabs>
  );
  const sidePanel = tab !== "preview" && (
    <Box
      ref={panel}
      role="tabpanel"
      id={`${id}-panel-${tab}`}
      aria-labelledby={`${id}-tab-${tab}`}
      sx={{
        flex: 1,
        minHeight: 0,
        overflow: "auto",
        bgcolor: "background.paper",
        display: "flex",
        flexDirection: "column",
      }}
    >
      {tab === "details" ? (
        <DetailsPanel document={document} form={canChange ? form : null} />
      ) : (
        <TextPanel content={document.content} />
      )}
    </Box>
  );

  return (
    <Box
      component="article"
      aria-label={document.title}
      sx={(theme) => ({
        display: "flex",
        flexDirection: "column",
        bgcolor: "background.default",
        // On a phone the document takes the whole screen, over the app's own bars.
        ...(isPhone
          ? { position: "fixed", inset: 0, zIndex: theme.zIndex.appBar + 1 }
          : { height: "100%" }),
      })}
    >
      <DocumentHeader
        document={document}
        compact={isPhone}
        onBack={closeDocument}
        onDelete={canDelete ? () => setConfirming(true) : undefined}
      />
      {split ? (
        <Box sx={{ flex: 1, minHeight: 0, display: "flex" }}>
          <Box sx={{ flex: 1, minWidth: 0 }}>{preview}</Box>
          <Box
            sx={{
              width: { xs: 340, md: 380 },
              flexShrink: 0,
              display: "flex",
              flexDirection: "column",
              borderLeft: 1,
              borderColor: "divider",
              bgcolor: "background.paper",
            }}
          >
            {tabs}
            {sidePanel}
            {saveBar}
          </Box>
        </Box>
      ) : (
        <>
          {tabs}
          <Box sx={{ position: "relative", flex: 1, minHeight: 0, display: "flex" }}>
            {/* Kept laid out behind the other tabs, so it neither reloads nor loses its place. */}
            <Box
              role="tabpanel"
              id={`${id}-panel-preview`}
              aria-labelledby={`${id}-tab-preview`}
              sx={{
                position: "absolute",
                inset: 0,
                visibility: tab === "preview" ? "visible" : "hidden",
              }}
            >
              {preview}
            </Box>
            <Box sx={{ position: "relative", flex: 1, minWidth: 0, display: tab === "preview" ? "none" : "flex", flexDirection: "column" }}>
              {sidePanel}
            </Box>
          </Box>
          {saveBar}
        </>
      )}

      <ConfirmDialog
        open={confirming}
        destructive
        busy={deleting}
        title={t("delete.title")}
        body={t("delete.body", { title: document.title })}
        onConfirm={() => void remove()}
        onClose={() => setConfirming(false)}
      />
      <ConfirmDialog
        open={guard.asking}
        destructive
        title={t("unsaved.title")}
        body={t("unsaved.body")}
        confirmLabel={t("unsaved.confirm")}
        onConfirm={guard.leave}
        onClose={guard.stay}
      />
    </Box>
  );
}
