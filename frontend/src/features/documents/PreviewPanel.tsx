import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Drawer from "@mui/material/Drawer";
import IconButton from "@mui/material/IconButton";
import Portal from "@mui/material/Portal";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { useState, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { fileUrl } from "@/api/client";
import FilePreview from "@/components/filePreview/FilePreview";
import { previewKind } from "@/components/filePreview/previewKind";
import PreviewSkeleton from "@/components/filePreview/PreviewSkeleton";
import MaterialSymbol, { type IconName } from "@/components/MaterialSymbol";
import TagChips from "@/components/TagChips";
import { useAuth } from "@/hooks/useAuth";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { formatDate } from "@/lib/dates";
import { iconSize, layout } from "@/theme";
import type { DocumentRow } from "@/types";
import { useCellNames } from "./useColumnText";

/** Going through the rows does not start a download for each of them. */
const FILE_DELAY_MS = 150;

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
  ...actions
}: PreviewPanelProps) {
  const { t } = useTranslation("documents");
  // The panel still has something to show while it slides out.
  const [shown, setShown] = useState(row);
  if (row && row !== shown) setShown(row);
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
        {shown && <Content row={shown} {...actions} />}
        {paddingBottom > 0 && <Box sx={{ flexShrink: 0, height: paddingBottom }} />}
      </Drawer>
    </Portal>
  );
}

type ContentProps = Omit<PreviewPanelProps, "row" | "covered" | "ref" | "paddingBottom"> & { row: DocumentRow };

function Content({ row, onPrevious, onNext, onOpen, onClose }: ContentProps) {
  const { t } = useTranslation("documents");
  const { name, sortTags } = useCellNames();
  const [fileOf, pending] = useDebouncedValue(row.id, FILE_DELAY_MS);
  const { can } = useAuth();
  const storagePath = can("view_storagepath") && name("storagePaths", row.storage_path);
  const subtitle = [name("correspondents", row.correspondent), formatDate(row.created)]
    .filter(Boolean)
    .join(" · ");
  const path = `/documents/${fileOf}`;
  const button = (icon: IconName, label: string, onClick: (() => void) | undefined) => (
    <Tooltip title={label}>
      {/* A disabled button shows no tooltip of its own. */}
      <span>
        <IconButton
          aria-label={label}
          disabled={!onClick}
          onClick={onClick}
          sx={{ color: "text.secondary" }}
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
        sx={{
          flexShrink: 0,
          display: "flex",
          alignItems: "flex-start",
          gap: 1.5,
          pl: 2,
          pr: 1,
          py: 1,
          borderBottom: 1,
          borderColor: "divider",
        }}
      >
        <Box sx={{ flex: 1, minWidth: 0, py: 0.75 }}>
          <Typography
            variant="subtitle1"
            component="h2"
            title={row.title}
            sx={{
              display: "-webkit-box",
              overflow: "hidden",
              overflowWrap: "anywhere",
              WebkitBoxOrient: "vertical",
              WebkitLineClamp: 2,
              lineHeight: 1.35,
            }}
          >
            {row.title}
          </Typography>
          <Box sx={{ display: "flex", alignItems: "center", mt: 0.25, color: "text.secondary" }}>
            <Typography variant="body2" noWrap>
              {subtitle}
            </Typography>
            {storagePath && (
              <>
                <Typography variant="body2" sx={{ whiteSpace: "pre" }}>
                  {" · "}
                </Typography>
                {/* Says what the name is of; "Not visible to you" needs it most. */}
                <MaterialSymbol icon="folder" size={iconSize.xs} sx={{ mr: 0.5 }} />
                <Typography variant="body2" noWrap title={storagePath} sx={{ minWidth: 48 }}>
                  {storagePath}
                </Typography>
              </>
            )}
          </Box>
          {row.tags.length > 0 && (
            <Box sx={{ mt: 0.75 }}>
              <TagChips tagIds={sortTags(row.tags)} />
            </Box>
          )}
        </Box>
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.25 }}>
          {button("keyboard_arrow_up", t("preview.previous"), onPrevious)}
          {button("keyboard_arrow_down", t("preview.next"), onNext)}
          <Button variant="outlined" size="small" onClick={onOpen} sx={{ mx: 0.75 }}>
            {t("preview.open")}
          </Button>
          {button("close", t("preview.close"), onClose)}
        </Box>
      </Box>
      <Box sx={{ flex: 1, minHeight: 0, bgcolor: "background.default" }}>
        {pending ? (
          <PreviewSkeleton />
        ) : (
          <FilePreview
            kind={previewKind(row)}
            url={fileUrl(`${path}/preview`)}
            downloadUrl={fileUrl(`${path}/download`)}
            title={row.title}
          />
        )}
      </Box>
    </>
  );
}
