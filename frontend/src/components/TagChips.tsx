import Box from "@mui/material/Box";
import Chip from "@mui/material/Chip";
import Tooltip from "@mui/material/Tooltip";
import { useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useReferenceData, useReferenceName } from "@/hooks/useReferenceData";
import { fitCount } from "@/lib/fitCount";
import type { Tag } from "@/types";
import TagChip from "./TagChip";

export interface TagChipsProps {
  tagIds: readonly number[];
  size?: "small" | "medium";
  /** Show every tag over as many lines as it takes, instead of one line. */
  wrap?: boolean;
}

type ShownTag = Pick<Tag, "id" | "name" | "color">;

const GAP = 4;
/** Room kept for "+99". */
const MORE_WIDTH = 40;

/** A row of tags: as many as fit, then "+N" naming the rest. */
export default function TagChips({ tagIds, size = "small", wrap = false }: TagChipsProps) {
  const { byId, statusOf } = useReferenceData();
  const nameOf = useReferenceName();
  const tags = tagIds.flatMap<ShownTag>((id) => {
    const tag = byId.tags.get(id);
    if (tag) return [tag];
    return statusOf("tags", id) === "pending" ? [] : [{ id, name: nameOf("tags", id) ?? "", color: "" }];
  });

  if (tags.length === 0) return null;
  if (wrap) {
    return (
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}>
        {tags.map((tag) => (
          <TagChip key={tag.id} tag={tag} size={size} />
        ))}
      </Box>
    );
  }
  // Another set of tags is another set of widths: remount and measure again.
  return <FittingRow key={tags.map((t) => t.id + t.name).join("|")} tags={tags} size={size} />;
}

function FittingRow({ tags, size }: { tags: ShownTag[]; size: "small" | "medium" }) {
  const { t } = useTranslation();
  const row = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(tags.length);

  useLayoutEffect(() => {
    const element = row.current;
    if (!element) return;
    // The first render shows every chip at its natural width.
    const widths = [...element.children].map((child) => (child as HTMLElement).offsetWidth);
    const fit = () => {
      // No width: not laid out (hidden, or no layout engine). Keep them all.
      if (element.clientWidth > 0) {
        setVisible(fitCount(widths, element.clientWidth, GAP, MORE_WIDTH));
      }
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const rest = tags.slice(visible);
  const names = rest.map((tag) => tag.name).join(", ");
  return (
    <Box
      ref={row}
      sx={{ display: "flex", alignItems: "center", gap: `${GAP}px`, minWidth: 0, width: "100%", overflow: "hidden" }}
    >
      {tags.slice(0, visible).map((tag) => (
        // Only a lone chip may shrink: the others were measured to fit.
        <TagChip key={tag.id} tag={tag} size={size} sx={{ flexShrink: visible === 1 ? 1 : 0 }} />
      ))}
      {rest.length > 0 && (
        <Tooltip title={names} enterTouchDelay={0}>
          <Chip
            size={size}
            variant="outlined"
            tabIndex={0}
            label={t("tags.more", { count: rest.length })}
            aria-label={t("tags.moreLabel", { count: rest.length, names })}
            sx={{ flexShrink: 0, fontWeight: 500, color: "text.secondary" }}
          />
        </Tooltip>
      )}
    </Box>
  );
}
