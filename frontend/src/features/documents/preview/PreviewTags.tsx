import Box from "@mui/material/Box";
import Chip from "@mui/material/Chip";
import Popover from "@mui/material/Popover";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import MaterialSymbol from "@/components/MaterialSymbol";
import TagAdder from "@/components/TagAdder";
import TagChip from "@/components/TagChip";
import NotifyHost from "@/hooks/NotifyHost";
import { useReferenceData } from "@/hooks/useReferenceData";
import { iconSize } from "@/theme";
import { useCellNames } from "../useColumnText";
import FieldError from "./FieldError";
import type { QuickEdit } from "./useQuickEdit";

const CHIP_HEIGHT = 26;
/** Four rows; more of them scroll, and the file keeps its room. */
const TAGS_MAX_HEIGHT = 4 * CHIP_HEIGHT + 3 * 4;
const PICKER_WIDTH = 280;

/** The tags as chips, each with a button to take it off, and one more to add others. */
export default function PreviewTags({ edit }: { edit: QuickEdit }) {
  const { t } = useTranslation("documents");
  const { byId } = useReferenceData();
  const { name, sortTags } = useCellNames();
  const [open, setOpen] = useState(false);
  const add = useRef<HTMLDivElement>(null);
  const chips = useRef<HTMLDivElement>(null);
  const tags = sortTags(edit.document.tags);

  // The button that was pressed goes with its chip: the focus moves to what takes its place.
  const removed = useRef<number | null>(null);
  useEffect(() => {
    if (removed.current === null) return;
    const buttons = chips.current?.querySelectorAll("button") ?? [];
    ([...buttons].at(removed.current) ?? add.current)?.focus();
    removed.current = null;
  }, [edit.document.tags]);

  return (
    <Box sx={{ minWidth: 0 }}>
      <Box
        ref={chips}
        sx={{ display: "flex", flexWrap: "wrap", gap: 0.5, maxHeight: TAGS_MAX_HEIGHT, overflowY: "auto" }}
      >
        {tags.map((id, index) => {
          const label = name("tags", id);
          return (
            <TagChip
              key={id}
              tag={{ name: label, color: byId.tags.get(id)?.color ?? "" }}
              remove={{
                label: t("preview.removeTag", { name: label }),
                onClick: () => {
                  removed.current = index;
                  edit.removeTag(id);
                },
              }}
              sx={{ height: CHIP_HEIGHT }}
            />
          );
        })}
        <Chip
          ref={add}
          size="small"
          variant="outlined"
          label={t("preview.addTag")}
          icon={<MaterialSymbol icon="add" size={iconSize.xs} />}
          onClick={() => setOpen(true)}
          aria-haspopup="dialog"
          aria-expanded={open}
          sx={{ height: CHIP_HEIGHT, fontWeight: 500, color: "text.secondary", borderStyle: "dashed" }}
        />
      </Box>
      <FieldError>{edit.errors.tags}</FieldError>
      <Popover
        open={open}
        onClose={() => setOpen(false)}
        anchorEl={() => add.current}
        anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
        slotProps={{
          paper: {
            role: "dialog",
            "aria-label": t("preview.addTag"),
            sx: { width: PICKER_WIDTH, mt: 0.5 },
          },
        }}
      >
        <TagAdder
          label={t("preview.findTag")}
          chosen={edit.document.tags}
          onAdd={edit.addTag}
          onClose={() => setOpen(false)}
        />
        <NotifyHost open={open} />
      </Popover>
    </Box>
  );
}
