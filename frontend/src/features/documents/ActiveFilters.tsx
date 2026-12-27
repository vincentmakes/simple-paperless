import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import type { ReactElement } from "react";
import { useTranslation } from "react-i18next";
import MaterialSymbol, { type IconName } from "@/components/MaterialSymbol";
import { useIsPhone } from "@/hooks/useViewport";
import { useReferenceData } from "@/hooks/useReferenceData";
import { formatDate } from "@/lib/dates";
import { iconSize } from "@/theme";
import ColorDot from "./ColorDot";
import { clearFilters, countFilters, TAG_MODES, type DocumentFilters } from "./filters";
import { useCellNames } from "./useColumnText";

export interface ActiveFiltersProps {
  filters: DocumentFilters;
  onChange: (filters: DocumentFilters) => void;
}

interface Item {
  key: string;
  label: string;
  icon?: IconName;
  color?: string;
  change: Partial<DocumentFilters>;
}

/** Each active filter as a chip that can be taken away. Nothing without filters. */
export default function ActiveFilters({ filters, onChange }: ActiveFiltersProps) {
  const { t } = useTranslation("documents");
  const { byId } = useReferenceData();
  const { name } = useCellNames();
  const isPhone = useIsPhone();
  if (countFilters(filters) === 0) return null;

  const tagText = {
    tags_any: (tag: string) => t("chips.tag", { tag }),
    tags_all: (tag: string) => t("chips.tagAll", { tag }),
    tags_none: (tag: string) => t("chips.tagNone", { tag }),
  };
  const range = (from: string | null, to: string | null) => {
    if (from && to) return `${formatDate(from)} – ${formatDate(to)}`;
    return from ? t("chips.from", { date: formatDate(from) }) : t("chips.until", { date: formatDate(to) });
  };
  const without = (ids: readonly number[], id: number) => ids.filter((other) => other !== id);

  const items: Item[] = [
    ...(filters.inbox
      ? [{ key: "inbox", label: t("chips.inbox"), icon: "inbox" as const, change: { inbox: false } }]
      : []),
    ...TAG_MODES.flatMap((mode) =>
      filters[mode].map((id) => ({
        key: `${mode}-${id}`,
        label: tagText[mode](name("tags", id)),
        color: byId.tags.get(id)?.color ?? "",
        change: { [mode]: without(filters[mode], id) },
      })),
    ),
    ...(filters.untagged
      ? [{ key: "untagged", label: t("axes.noTags"), icon: "label_off" as const, change: { untagged: false } }]
      : []),
    ...filters.correspondents.map((id) => ({
      key: `correspondent-${id}`,
      label: name("correspondents", id),
      icon: "person" as const,
      change: { correspondents: without(filters.correspondents, id) },
    })),
    ...(filters.no_correspondent
      ? [{ key: "no-c", label: t("axes.noCorrespondent"), icon: "person" as const, change: { no_correspondent: false } }]
      : []),
    ...filters.document_types.map((id) => ({
      key: `type-${id}`,
      label: name("documentTypes", id),
      icon: "description" as const,
      change: { document_types: without(filters.document_types, id) },
    })),
    ...(filters.no_document_type
      ? [{ key: "no-t", label: t("axes.noDocumentType"), icon: "description" as const, change: { no_document_type: false } }]
      : []),
    ...(filters.created_from || filters.created_to
      ? [{
          key: "created",
          label: t("chips.created", { range: range(filters.created_from, filters.created_to) }),
          icon: "calendar_today" as const,
          change: { created_from: null, created_to: null },
        }]
      : []),
    ...(filters.added_from || filters.added_to
      ? [{
          key: "added",
          label: t("chips.added", { range: range(filters.added_from, filters.added_to) }),
          icon: "schedule" as const,
          change: { added_from: null, added_to: null },
        }]
      : []),
  ];

  const marker = ({ icon, color }: Item): ReactElement =>
    icon ? (
      <MaterialSymbol icon={icon} size={iconSize.xs} />
    ) : (
      <ColorDot color={color ?? ""} />
    );

  return (
    <Box
      role="group"
      aria-label={t("chips.label")}
      sx={{
        display: "flex",
        alignItems: "center",
        gap: 0.75,
        // One line that scrolls on a phone, as many as it takes elsewhere.
        flexWrap: isPhone ? "nowrap" : "wrap",
        overflowX: isPhone ? "auto" : "visible",
        scrollbarWidth: "none",
        "&::-webkit-scrollbar": { display: "none" },
        mx: isPhone ? -2 : 0,
        px: isPhone ? 2 : 0,
        // Room for the focus ring inside the scrolling box.
        py: isPhone ? 0.5 : 0,
      }}
    >
      {items.map((item) => (
        <Chip
          key={item.key}
          size={isPhone ? "medium" : "small"}
          variant="outlined"
          icon={marker(item)}
          label={item.label}
          onDelete={() => onChange({ ...filters, ...item.change })}
          deleteIcon={
            <Box
              component="button"
              type="button"
              aria-label={t("chips.remove", { filter: item.label })}
              sx={{
                all: "unset",
                display: "grid",
                placeItems: "center",
                cursor: "pointer",
                borderRadius: 1,
                position: "relative",
                // Reaches the 44px a finger needs.
                "&::after": { content: '""', position: "absolute", inset: "-3px" },
                // Three deep: the chip has a colour of its own for this.
                "&&&": { color: "text.secondary" },
                "&&&:hover": { color: "text.primary" },
                "&:focus-visible": { outline: 2, outlineStyle: "solid", outlineColor: "primary.main" },
              }}
            >
              <MaterialSymbol icon="close" size={iconSize.xs} />
            </Box>
          }
          // The button inside does it; the chip itself is not a control.
          tabIndex={-1}
          sx={{
            flexShrink: 0,
            maxWidth: 320,
            height: { xs: 38, sm: 28 },
            fontSize: 13,
            bgcolor: "background.paper",
            "& .MuiChip-icon": { ml: 1, mr: -0.25, color: "text.secondary" },
            "& .MuiChip-deleteIcon": { width: { xs: 38, sm: 20 }, height: { xs: 38, sm: 20 }, mr: { xs: 0, sm: 0.5 }, ml: { xs: -1, sm: -0.25 } },
          }}
        />
      ))}
      <Button
        size="small"
        onClick={() => onChange(clearFilters(filters))}
        sx={{ flexShrink: 0, whiteSpace: "nowrap" }}
      >
        {t("filters.clearAll")}
      </Button>
    </Box>
  );
}
