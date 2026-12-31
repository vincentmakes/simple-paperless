import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import Typography from "@mui/material/Typography";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import MaterialSymbol, { type IconName } from "@/components/MaterialSymbol";
import { useIsPhone } from "@/hooks/useViewport";
import { useLookUp, useReferenceData } from "@/hooks/useReferenceData";
import { formatDate } from "@/lib/dates";
import { buildStoragePathTree, summarizeSelection } from "@/lib/storagePathTree";
import { iconSize, layout, radius } from "@/theme";
import ColorDot from "./ColorDot";
import { countFilters, TAG_MODES, type DocumentFilters } from "./filters";
import { useCellNames } from "./useColumnText";

export interface ActiveFiltersProps {
  filters: DocumentFilters;
  onChange: (filters: DocumentFilters) => void;
  onClearAll: () => void;
  /** The open view; `changed` when the list does not show it as it was saved. */
  view?: { name: string; changed: boolean; onLeave: () => void };
  /** Name a folder of storage paths that is selected as a whole by its own name. */
  storagePathFolders: boolean;
}

interface Item {
  key: string;
  label: string;
  icon?: IconName;
  color?: string;
  change: Partial<DocumentFilters>;
}

/** The open view and each active filter, as chips that can be taken away. Nothing without either. */
export default function ActiveFilters({
  filters,
  onChange,
  onClearAll,
  view,
  storagePathFolders,
}: ActiveFiltersProps) {
  const { t } = useTranslation("documents");
  const { byId, storagePaths, statusOf } = useReferenceData();
  const { name } = useCellNames();
  const isPhone = useIsPhone();
  // A bookmark can name what no document in the list has.
  useLookUp(
    useMemo(
      () => ({
        tags: TAG_MODES.flatMap((mode) => filters[mode]),
        correspondents: filters.correspondents,
        documentTypes: filters.document_types,
        storagePaths: filters.storage_paths,
      }),
      [filters],
    ),
  );
  const count = countFilters(filters);
  if (count === 0 && !view) return null;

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

  const pathChip = (key: string, label: string, ids: readonly number[]): Item => ({
    key: `path-${key}`,
    label,
    icon: "folder",
    change: { storage_paths: filters.storage_paths.filter((id) => !ids.includes(id)) },
  });
  const folders = storagePathFolders ? buildStoragePathTree(storagePaths) : [];
  const inFolders = summarizeSelection(folders, new Set(filters.storage_paths)).flatMap((choice) =>
    choice.kind === "folder" ? [choice.node] : [],
  );
  const foldered = new Set(inFolders.flatMap((node) => node.ids));
  // All that this user may not see would read the same: one chip for them.
  const unseen = filters.storage_paths.filter((id) => !byId.storagePaths.has(id));
  const unsettled = unseen.find((id) => statusOf("storagePaths", id) === "pending") ?? unseen[0];

  const items: Item[] = [
    ...(filters.inbox
      ? [{ key: "inbox", label: t("chips.inbox"), icon: "inbox" as const, change: { inbox: false } }]
      : []),
    ...(filters.added_days
      ? [{
          key: "recent",
          label: t("chips.recent", { count: filters.added_days }),
          icon: "history" as const,
          change: { added_days: null },
        }]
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
    ...inFolders.map((node) => pathChip(node.key, node.fullName, node.ids)),
    ...filters.storage_paths
      .filter((id) => byId.storagePaths.has(id) && !foldered.has(id))
      .map((id) => pathChip(String(id), name("storagePaths", id), [id])),
    ...(unseen.length > 0
      ? [pathChip("unseen", name("storagePaths", unsettled) || t("common:states.loading"), unseen)]
      : []),
    ...(filters.no_storage_path
      ? [{ key: "no-p", label: t("axes.noStoragePath"), icon: "folder" as const, change: { no_storage_path: false } }]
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
        // The buttons reach out of their chips, and what scrolls also clips.
        minHeight: isPhone ? layout.touchTarget : undefined,
      }}
    >
      {view && (
        <FilterChip
          item={{ label: view.name, icon: "bookmark-fill" }}
          note={view.changed ? t("views.changed") : undefined}
          removeLabel={t("views.leave", { view: view.name })}
          onRemove={view.onLeave}
        />
      )}
      {items.map((item) => (
        <FilterChip
          key={item.key}
          item={item}
          removeLabel={t("chips.remove", { filter: item.label })}
          onRemove={() => onChange({ ...filters, ...item.change })}
        />
      ))}
      {count > 0 && (
        <Button size="small" onClick={onClearAll} sx={{ flexShrink: 0, whiteSpace: "nowrap" }}>
          {t("filters.clearAll")}
        </Button>
      )}
    </Box>
  );
}

/** Height of a chip, and width and height of its button. */
const CHIP_SIZE = { xs: 36, sm: 28 } as const;

interface FilterChipProps {
  item: Pick<Item, "label" | "icon" | "color">;
  /** After the label, and never cut off. */
  note?: string;
  removeLabel: string;
  onRemove: () => void;
}

/**
 * A text with one button in it. Not MUI's `Chip`: one that can be deleted is a
 * button itself, and a button must not hold another.
 */
function FilterChip({ item, note, removeLabel, onRemove }: FilterChipProps) {
  return (
    <Box
      sx={{
        display: "flex",
        alignItems: "center",
        flexShrink: 0,
        maxWidth: 320,
        height: CHIP_SIZE,
        pl: 1,
        border: 1,
        borderColor: "divider",
        borderRadius: `${radius.chip}px`,
        bgcolor: "background.paper",
        color: "text.secondary",
      }}
    >
      {item.icon ? (
        <MaterialSymbol icon={item.icon} size={iconSize.xs} />
      ) : (
        <ColorDot color={item.color ?? ""} />
      )}
      <Typography noWrap sx={{ fontSize: 13, color: "text.primary", ml: 0.75 }}>
        {item.label}
      </Typography>
      {note && (
        <Typography noWrap sx={{ fontSize: 13, flexShrink: 0, ml: 0.5 }}>
          · {note}
        </Typography>
      )}
      <ButtonBase
        aria-label={removeLabel}
        onClick={onRemove}
        disableRipple
        sx={{
          flexShrink: 0,
          width: CHIP_SIZE,
          height: CHIP_SIZE,
          borderRadius: `${radius.chip}px`,
          "&:hover": { color: "text.primary" },
          // The ring stays inside the chip, clear of the edge that clips.
          "&.Mui-focusVisible": { outlineOffset: -4 },
          // The chip stays slim, and a finger still gets its 44px.
          "&::after": {
            content: '""',
            position: "absolute",
            inset: { xs: `${(CHIP_SIZE.xs - layout.touchTarget) / 2}px`, sm: 0 },
          },
        }}
      >
        <MaterialSymbol icon="close" size={iconSize.xs} />
      </ButtonBase>
    </Box>
  );
}
