import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import type { ICellRendererParams } from "ag-grid-community";
import { useContext, useEffect, useRef, type PointerEvent } from "react";
import type { GroupedRow } from "@/components/grid/rowGrouping";
import { useSelectedIds } from "@/components/grid/selection";
import MaterialSymbol from "@/components/MaterialSymbol";
import TagChips from "@/components/TagChips";
import { formatDate } from "@/lib/dates";
import { documentFileUrl } from "@/lib/documentFileUrl";
import { iconSize, radius } from "@/theme";
import type { DocumentRow } from "@/types";
import { PhoneListContext } from "./phoneListContext";
import { PHONE_ROW as P, phoneRowIndent } from "./phoneRowHeight";
import { useCellNames } from "./useColumnText";

const LONG_PRESS_MS = 450;
/** A finger is never quite still. */
const MOVE_TOLERANCE = 10;

/** Calls `onLongPress` for a touch that stays put; scrolling cancels it. */
function useLongPress(onLongPress: () => void) {
  const press = useRef<{ timer: number; x: number; y: number } | null>(null);
  const cancel = () => {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
  };
  useEffect(() => cancel, []);
  return {
    onPointerDown: (event: PointerEvent) => {
      cancel();
      if (event.pointerType === "mouse" || !event.isPrimary) return;
      const timer = window.setTimeout(() => {
        press.current = null;
        onLongPress();
      }, LONG_PRESS_MS);
      press.current = { timer, x: event.clientX, y: event.clientY };
    },
    onPointerMove: ({ clientX, clientY }: PointerEvent) => {
      const start = press.current;
      if (start && Math.hypot(clientX - start.x, clientY - start.y) > MOVE_TOLERANCE) cancel();
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onPointerLeave: cancel,
  };
}

/** A document on a phone: page thumbnail, title, who and when, tags. */
export default function PhoneRow({ data }: ICellRendererParams<GroupedRow<DocumentRow>>) {
  const { selecting, selection, startSelecting } = useContext(PhoneListContext);
  const { name, sortTags } = useCellNames();
  const selected = useSelectedIds(selection).has(data?.id ?? 0);
  const longPress = useLongPress(() => data && startSelecting(data));
  if (!data) return null;
  const meta = [name("correspondents", data.correspondent), formatDate(data.created)];
  return (
    <Box
      {...longPress}
      // The system's own long-press menu would open on top.
      onContextMenu={(event) => event.preventDefault()}
      sx={{
        display: "flex",
        alignItems: "flex-start",
        gap: `${P.gap}px`,
        height: "100%",
        pl: `${P.paddingX + phoneRowIndent(data)}px`,
        pr: `${P.paddingX}px`,
        py: `${P.paddingY}px`,
        userSelect: "none",
        WebkitTouchCallout: "none",
      }}
    >
      <Thumbnail document={data} selecting={selecting} selected={selected} />
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography
          component="div"
          sx={{
            fontSize: P.titleSize,
            fontWeight: 500,
            lineHeight: `${P.titleLine}px`,
            display: "-webkit-box",
            WebkitBoxOrient: "vertical",
            WebkitLineClamp: 2,
            overflow: "hidden",
            overflowWrap: "anywhere",
          }}
        >
          {data.title}
        </Typography>
        <Typography
          component="div"
          noWrap
          sx={{
            mt: `${P.metaGap}px`,
            fontSize: 13,
            lineHeight: `${P.metaLine}px`,
            color: "text.secondary",
          }}
        >
          {meta.filter(Boolean).join(" · ")}
        </Typography>
        {data.tags.length > 0 && (
          <Box sx={{ mt: `${P.tagsGap}px`, height: P.tagsHeight }}>
            <TagChips tagIds={sortTags(data.tags)} />
          </Box>
        )}
      </Box>
    </Box>
  );
}

function Thumbnail({ document, selecting, selected }: { document: DocumentRow; selecting: boolean; selected: boolean }) {
  return (
    <Box
      sx={(theme) => ({
        position: "relative",
        flexShrink: 0,
        width: P.thumbWidth,
        height: P.thumbHeight,
        borderRadius: "6px",
        overflow: "hidden",
        border: 1,
        borderColor: "divider",
        bgcolor: "background.default",
        "& img": {
          display: "block",
          width: "100%",
          height: "100%",
          objectFit: "cover",
          objectPosition: "top",
          // White paper glares on a dark screen.
          opacity: selecting ? 0.45 : theme.palette.mode === "dark" ? 0.88 : 1,
        },
      })}
    >
      <img src={documentFileUrl(document, "thumb")} alt="" loading="lazy" draggable={false} />
      {selecting && (
        <Box
          sx={{
            position: "absolute",
            inset: 0,
            display: "grid",
            placeItems: "center",
          }}
        >
          {/* The same circle, empty or filled, so that nothing jumps under the finger. */}
          <Box
            sx={{
              display: "grid",
              placeItems: "center",
              width: 22,
              height: 22,
              borderRadius: `${radius.pill}px`,
              border: 2,
              borderColor: selected ? "primary.main" : "text.secondary",
              bgcolor: selected ? "primary.main" : "background.paper",
              color: "primary.contrastText",
            }}
          >
            {selected && <MaterialSymbol icon="check" size={iconSize.xs} />}
          </Box>
        </Box>
      )}
    </Box>
  );
}
