import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Drawer from "@mui/material/Drawer";
import IconButton from "@mui/material/IconButton";
import Portal from "@mui/material/Portal";
import type { SxProps, Theme } from "@mui/material/styles";
import Tooltip from "@mui/material/Tooltip";
import { useLayoutEffect, useMemo, useRef, useState, type Ref } from "react";
import { useTranslation } from "react-i18next";
import FilePreview from "@/components/filePreview/FilePreview";
import { previewKind } from "@/components/filePreview/previewKind";
import PreviewSkeleton from "@/components/filePreview/PreviewSkeleton";
import MaterialSymbol, { type IconName } from "@/components/MaterialSymbol";
import AnalyseAgainButton from "@/features/document-detail/AnalyseAgainButton";
import { REMOVE_FROM_INBOX_ICON } from "@/features/document-detail/removeFromInboxIcon";
import WaitingForAnalysis from "@/features/document-detail/WaitingForAnalysis";
import { useAuth } from "@/hooks/useAuth";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useLookUpDocuments } from "@/hooks/useReferenceData";
import { useInboxTagIds, useRescanTagId } from "@/hooks/useTagTree";
import { documentFileUrl } from "@/lib/documentFileUrl";
import { isInInbox } from "@/lib/tagTree";
import { iconSize, layout, radius } from "@/theme";
import type { DocumentRow } from "@/types";
import PreviewDetails from "./preview/PreviewDetails";
import PreviewTitle from "./preview/PreviewTitle";
import { SETTLE_DELAY_MS, useQuickEdit, type QuickEdit } from "./preview/useQuickEdit";
import { useRotation } from "./rotateContext";

export interface PreviewPanelProps {
  /** `null`: closed. */
  row: DocumentRow | null;
  /** An open document has the window: out of sight and reach, but as it was afterwards. */
  covered?: boolean;
  /** Left out at the first and at the last row. */
  onPrevious?: () => void;
  onNext?: () => void;
  onOpen: () => void;
  onClose: () => void;
  /** The part of the details that can be folded away. */
  detailsOpen: boolean;
  onDetailsOpenChange: (open: boolean) => void;
  /** The panel has news of the document: what the server made of a change, or had before the list. */
  onSaved: (document: DocumentRow) => void;
  /** "Remove from inbox" was pressed, and nothing has been sent yet. */
  onLeavingInbox: () => void;
  /**
   * The document has left the inbox, and the user is still looking at it. Returns whether the panel gets
   * another one now.
   */
  onLeftInbox: (id: number) => boolean;
  /** Room at the lower edge for what floats over the panel. */
  paddingBottom?: number;
  ref?: Ref<HTMLDivElement>;
}

/**
 * A document beside the list it was picked from, over the whole height of the
 * window. The list keeps its width and stays in use, so the drawer is persistent:
 * a temporary one is a modal and hides the page from assistive technology.
 */
export default function PreviewPanel({
  row,
  covered = false,
  ref,
  paddingBottom = 0,
  onSaved,
  onLeftInbox,
  ...content
}: PreviewPanelProps) {
  const { t } = useTranslation("documents");
  // The panel still has something to show while it slides out.
  const [shown, setShown] = useState(row);
  if (row && row !== shown) setShown(row);
  // Here, not in the content: requests may still be running when the panel closes.
  const edit = useQuickEdit(shown, onSaved, { open: row !== null, covered, onLeftInbox });
  // The server may name a tag that is newer than the lists.
  const document = edit?.document;
  useLookUpDocuments(useMemo(() => (document ? [document] : []), [document]));
  return (
    <Portal>
      <Drawer
        ref={ref}
        variant="persistent"
        anchor="right"
        open={row !== null}
        inert={covered}
        sx={{ visibility: covered ? "hidden" : "visible" }}
        slotProps={{
          transition: { unmountOnExit: true },
          paper: {
            role: "complementary",
            "aria-label": t("preview.panel"),
            // A persistent drawer is flat, for one that is part of the page.
            elevation: 16,
            sx: {
              width: layout.previewPanelWidth,
              maxWidth: "100%",
              pt: "env(safe-area-inset-top)",
              pr: "env(safe-area-inset-right)",
              pb: "env(safe-area-inset-bottom)",
            },
          },
        }}
      >
        {edit && <Content edit={edit} {...content} />}
        {paddingBottom > 0 && <Box sx={{ flexShrink: 0, height: paddingBottom }} />}
      </Drawer>
    </Portal>
  );
}

const QUIET: SxProps<Theme> = { color: "text.secondary" };
/** The one that approves, unlike those that lead somewhere. As large as they are. */
const DONE: SxProps<Theme> = {
  mr: 0.5,
  borderRadius: `${radius.pill}px`,
  color: "success.contrastText",
  bgcolor: "success.main",
  "&:hover": { bgcolor: "success.dark" },
};

interface RemoveButtonProps {
  /** The one that a press takes out. */
  documentId: number;
  busy: boolean;
  onClick: () => void;
  /** It is about to go, and had the focus. */
  onGoneWithFocus: () => void;
}

/**
 * "Remove from inbox". It stays the same button while its document is on its way and when the panel goes
 * on to the next one: whoever works through the inbox with the keyboard keeps the focus on it.
 */
function RemoveButton({ documentId, busy, onClick, onGoneWithFocus }: RemoveButtonProps) {
  const { t } = useTranslation("documents");
  const element = useRef<HTMLButtonElement>(null);
  const gone = useRef(() => {});
  useLayoutEffect(() => {
    const button = element.current;
    gone.current = () => {
      if (button && button === window.document.activeElement) onGoneWithFocus();
    };
  });
  useLayoutEffect(() => () => gone.current(), []);
  /** Which document the click before was for. */
  const clickedFor = useRef<number | null>(null);
  const name = t("preview.done");
  return (
    <Tooltip title={name}>
      <IconButton
        ref={element}
        aria-label={name}
        aria-busy={busy}
        // Not `disabled`: that would drop the focus.
        aria-disabled={busy}
        onClick={({ detail }) => {
          // The second half of a double click may find the next document here already, which nobody has looked at.
          // Only that one is ignored: whoever goes on clicking fast means the document that is there by then.
          const strayed = detail > 1 && clickedFor.current !== documentId;
          clickedFor.current = documentId;
          if (!busy && !strayed) onClick();
        }}
        // Held down, Enter would go through the whole inbox.
        onKeyDown={(event) => event.repeat && event.key === "Enter" && event.preventDefault()}
        sx={DONE}
      >
        {busy ? (
          <CircularProgress color="inherit" size={iconSize.md} />
        ) : (
          <MaterialSymbol icon={REMOVE_FROM_INBOX_ICON} size={iconSize.md} />
        )}
      </IconButton>
    </Tooltip>
  );
}

type ContentProps = Pick<
  PreviewPanelProps,
  "onPrevious" | "onNext" | "onOpen" | "onClose" | "onLeavingInbox" | "detailsOpen" | "onDetailsOpenChange"
> & { edit: QuickEdit };

function Content({ edit, detailsOpen, onDetailsOpenChange, ...actions }: ContentProps) {
  const { t } = useTranslation("documents");
  const { onPrevious, onNext, onOpen, onClose, onLeavingInbox } = actions;
  const { document } = edit;
  const [, pending] = useDebouncedValue(document.id, SETTLE_DELAY_MS);
  const { can } = useAuth();
  const editable = document.user_can_change && can("change_document");
  const inInbox = isInInbox(document.tags, useInboxTagIds());
  const nextButton = useRef<HTMLButtonElement>(null);
  const openButton = useRef<HTMLButtonElement>(null);
  const rescanTagId = useRescanTagId();
  const waiting = editable && rescanTagId !== null && document.tags.includes(rescanTagId);
  const rotation = useRotation(document);
  const askedForAnalysis = useRef(false);
  // The button goes with the inbox tag. The focus moves to what is probably wanted next, once these are as
  // they will be: a Next that is about to be disabled cannot keep it.
  const focusLost = useRef(false);
  useLayoutEffect(() => {
    if (!focusLost.current) return;
    focusLost.current = false;
    (onNext ? nextButton : openButton).current?.focus();
  });
  const finish = () => {
    // Before the request: afterwards the row may have left the list.
    onLeavingInbox();
    edit.finish();
  };
  const analyseAgain = (tag: number) => {
    askedForAnalysis.current = true;
    edit.analyseAgain(tag);
  };
  const button = (
    icon: IconName,
    label: string,
    onClick: (() => void) | undefined,
    ref?: Ref<HTMLButtonElement>,
  ) => (
    <Tooltip title={label}>
      {/* A disabled button shows no tooltip of its own. */}
      <span>
        <IconButton
          ref={ref}
          aria-label={label}
          disabled={!onClick}
          onClick={onClick}
          sx={QUIET}
        >
          <MaterialSymbol icon={icon} size={iconSize.md} />
        </IconButton>
      </span>
    </Tooltip>
  );
  return (
    <>
      <Box
        component="header"
        sx={{ flexShrink: 0, pl: 2, pr: 1, pt: 1, pb: 0.5, borderBottom: 1, borderColor: "divider" }}
      >
        <Box sx={{ display: "flex", alignItems: "flex-start", gap: 1.5 }}>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            {/* What is typed for one document ends with it. */}
            <PreviewTitle key={document.id} edit={edit} editable={editable} />
            {/* Not among the buttons, where words have no room. */}
            {waiting && <WaitingForAnalysis asked={askedForAnalysis} />}
          </Box>
          <Box sx={{ display: "flex", alignItems: "center", gap: 0.25 }}>
            {/* First, so that the others stay where they are when they go. */}
            {editable && rescanTagId !== null && !waiting && (
              <Box sx={{ mr: 0.5 }}>
                <AnalyseAgainButton onClick={() => analyseAgain(rescanTagId)} />
              </Box>
            )}
            {editable && (inInbox || edit.finishing) && (
              <RemoveButton
                documentId={document.id}
                busy={edit.finishing}
                onClick={finish}
                onGoneWithFocus={() => {
                  focusLost.current = true;
                }}
              />
            )}
            {button("keyboard_arrow_up", t("preview.previous"), onPrevious)}
            {button("keyboard_arrow_down", t("preview.next"), onNext, nextButton)}
            <Button ref={openButton} variant="outlined" size="small" onClick={onOpen} sx={{ mx: 0.75 }}>
              {t("preview.open")}
            </Button>
            {button("close", t("preview.close"), onClose)}
          </Box>
        </Box>
        <PreviewDetails
          key={document.id}
          edit={edit}
          editable={editable}
          open={detailsOpen}
          onOpenChange={onDetailsOpenChange}
        />
      </Box>
      <Box sx={{ flex: 1, minHeight: 0, bgcolor: "background.default" }}>
        {pending ? (
          <PreviewSkeleton />
        ) : (
          <FilePreview
            kind={previewKind(document)}
            url={documentFileUrl(document, "preview")}
            downloadUrl={documentFileUrl(document, "download")}
            title={document.title}
            rotation={rotation}
          />
        )}
      </Box>
    </>
  );
}
