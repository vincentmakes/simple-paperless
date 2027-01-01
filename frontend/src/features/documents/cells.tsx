import Box from "@mui/material/Box";
import CircularProgress from "@mui/material/CircularProgress";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import type { ICellRendererParams, IHeaderParams } from "ag-grid-community";
import { useContext, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { GroupedRow } from "@/components/grid/rowGrouping";
import { memberIndent } from "@/components/grid/treeIndent";
import TruncatedText from "@/components/grid/TruncatedText";
import MaterialSymbol, { type IconName } from "@/components/MaterialSymbol";
import TagChips from "@/components/TagChips";
import { REMOVE_FROM_INBOX_ICON } from "@/features/document-detail/removeFromInboxIcon";
import { useInboxTagIds } from "@/hooks/useTagTree";
import { fileTypeIcon } from "@/lib/fileType";
import { iconSize } from "@/theme";
import type { DocumentRow } from "@/types";
import { canLeaveInbox } from "./inbox";
import { PreviewContext } from "./previewContext";
import { RowActionsContext } from "./rowActionsContext";
import { useCellNames } from "./useColumnText";
import { hasThumbnails } from "./useThumbnailPreview";

type CellParams = ICellRendererParams<GroupedRow<DocumentRow>>;

const LINE = 24;

/**
 * An icon that says something by itself. Its name stands beside it when there is room for all of
 * it; else it wraps into a second line, which is cut off.
 */
function NamedIcon({ icon, name }: { icon: IconName; name: string }) {
  return (
    <Tooltip title={name}>
      <Box role="img" aria-label={name} sx={{ display: "flex", alignItems: "center", height: "100%", minWidth: 0 }}>
        <Box
          sx={{
            display: "flex",
            flexWrap: "wrap",
            columnGap: 1,
            height: LINE,
            lineHeight: `${LINE}px`,
            overflow: "hidden",
            whiteSpace: "nowrap",
          }}
        >
          <Box sx={{ display: "flex", alignItems: "center", height: LINE }}>
            <MaterialSymbol icon={icon} size={iconSize.md} color="text.secondary" />
          </Box>
          <span>{name}</span>
        </Box>
      </Box>
    </Tooltip>
  );
}

export function FileTypeCell({ value, valueFormatted }: CellParams) {
  return <NamedIcon icon={fileTypeIcon(value ?? null)} name={valueFormatted ?? ""} />;
}

/** At its usual width the column is too narrow for its name. */
export function FileTypeHeader({ displayName }: IHeaderParams<DocumentRow>) {
  return <NamedIcon icon="draft" name={displayName} />;
}

/** A button in a row. The grid leaves its clicks alone: see `useRowGrouping`. */
const ROW_BUTTON = { flexShrink: 0, p: 0.5, ml: -0.5 } as const;
/** Around such a button, `inset` pixels wide: a near miss must not open the document. */
const nearMiss = (inset: string) => ({ content: '""', position: "absolute", inset }) as const;

function PreviewButton({ data }: { data: DocumentRow }) {
  const { t } = useTranslation("documents");
  const { shownId, toggle } = useContext(PreviewContext);
  const shown = shownId === data.id;
  const [named, setNamed] = useState(false);
  return (
    <Tooltip
      title={t("preview.show")}
      open={named}
      // Where pointing at the eye brings the thumbnail, one of the two is enough.
      onOpen={({ type }) => setNamed(!(type === "mouseover" && hasThumbnails(shownId)))}
      onClose={() => setNamed(false)}
    >
      <IconButton
        size="small"
        aria-label={t("preview.show")}
        aria-pressed={shown}
        onClick={() => toggle(data)}
        // The keyboard may have opened it before the mouse came.
        onMouseEnter={() => hasThumbnails(shownId) && setNamed(false)}
        sx={{
          ...ROW_BUTTON,
          color: shown ? "primary.main" : "text.secondary",
          "&::after": nearMiss("-8px -4px"),
        }}
      >
        <MaterialSymbol icon="visibility" size={iconSize.md} />
      </IconButton>
    </Tooltip>
  );
}

export function TitleCell({ data }: CellParams) {
  if (!data) return null;
  return (
    <Box sx={{ display: "flex", alignItems: "center", height: "100%", minWidth: 0 }}>
      {data.__level !== undefined && (
        // Gives way too when the user has made the column narrow, but only after the title.
        <Box data-testid="indent" sx={{ width: memberIndent(data.__level).desktop, flexShrink: 1 }} />
      )}
      <PreviewButton data={data} />
      <TruncatedText text={data.title} sx={{ ml: 1, fontWeight: 500, minWidth: 36, flexShrink: 1e4 }} />
    </Box>
  );
}

export function TextCell({ valueFormatted }: CellParams) {
  return <TruncatedText text={valueFormatted ?? ""} />;
}

export function TagsCell({ data }: CellParams) {
  const { sortTags } = useCellNames();
  if (!data) return null;
  return (
    <Box sx={{ display: "flex", alignItems: "center", height: "100%", minWidth: 0 }}>
      <TagChips tagIds={sortTags(data.tags)} />
    </Box>
  );
}

export function InboxHeader({ displayName }: IHeaderParams<DocumentRow>) {
  return <NamedIcon icon="inbox" name={displayName} />;
}

/**
 * Not a toggle, so without `aria-pressed`. While its document is on its way it stays the same
 * button, so that it keeps the focus; the page ignores a second click.
 */
function RemoveFromInboxButton({ data }: { data: GroupedRow<DocumentRow> }) {
  const { t } = useTranslation("documents");
  const { removeFromInbox, pending, onButtonGone } = useContext(RowActionsContext);
  const busy = pending.has(data.id);
  const gone = useRef(() => {});
  useLayoutEffect(() => {
    gone.current = () => onButtonGone(data);
  });
  useLayoutEffect(() => () => gone.current(), []);
  const name = t("columns.removeFromInbox");
  return (
    <Tooltip title={name}>
      <IconButton
        size="small"
        color="success"
        aria-label={name}
        aria-busy={busy}
        // A press of a key has no clicks to count.
        onClick={({ detail }) => busy || removeFromInbox(data, detail === 0)}
        // Held down, Enter would go on to the next document, and through the whole inbox.
        onKeyDown={(event) => event.repeat && event.key === "Enter" && event.preventDefault()}
        sx={{ ...ROW_BUTTON, "&::after": nearMiss("-8px") }}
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

/** Empty for a document that is not in the inbox, or that the user may not change. */
export function InboxCell({ data }: CellParams) {
  const inboxTagIds = useInboxTagIds();
  const { shownId } = useContext(PreviewContext);
  if (!data) return null;
  return (
    <Box
      // The mark of the previewed row, see `DocumentGrid`: the eye may have been scrolled out of sight.
      data-previewed={shownId === data.id || undefined}
      sx={{ display: "flex", alignItems: "center", height: "100%" }}
    >
      {canLeaveInbox(data, inboxTagIds) && <RemoveFromInboxButton data={data} />}
    </Box>
  );
}
