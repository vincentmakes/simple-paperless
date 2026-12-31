import Box from "@mui/material/Box";
import IconButton from "@mui/material/IconButton";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Tooltip from "@mui/material/Tooltip";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { AxisNesting } from "@/components/grid/GroupByMenu";
import MaterialSymbol, { type IconName } from "@/components/MaterialSymbol";
import { useAuth } from "@/hooks/useAuth";
import { useReferenceData } from "@/hooks/useReferenceData";
import { inboxFirst } from "@/lib/tagTree";
import { iconSize } from "@/theme";
import type { Tag } from "@/types";
import { RECENT_DAYS } from "../dateRanges";
import {
  activeTagMode,
  clearSection,
  countFilters,
  switchTagMode,
  type DocumentFilters,
  type FilterSection as SectionName,
  type TagMode,
} from "../filters";
import ChoiceChip from "./ChoiceChip";
import DateRangeFields from "./DateRangeFields";
import FilterSection from "./FilterSection";
import OptionList from "./OptionList";
import StoragePathTree from "./StoragePathTree";
import SwitchRow from "./SwitchRow";
import TagTree from "./TagTree";

export interface FilterPanelProps {
  filters: DocumentFilters;
  onChange: (filters: DocumentFilters) => void;
  openSections: readonly SectionName[];
  onOpenSectionsChange: (sections: SectionName[]) => void;
  /** Whether tags are shown inside their parents, and storage paths as folders. */
  nestings?: readonly AxisNesting[];
}

const tagOption = (tag: Tag) => ({
  id: tag.id,
  name: tag.name,
  count: tag.document_count,
  color: tag.color,
});
const entityOption = (item: { id: number; name: string; document_count: number }) => ({
  id: item.id,
  name: item.name,
  count: item.document_count,
});

/** Every filter, in sections. The same in the sidebar and in the phone's sheet. */
export default function FilterPanel({
  filters,
  onChange,
  openSections,
  onOpenSectionsChange,
  nestings = [],
}: FilterPanelProps) {
  const { t } = useTranslation("documents");
  const { can } = useAuth();
  const { tags, correspondents, documentTypes, storagePaths } = useReferenceData();
  const [pickedMode, setPickedMode] = useState<TagMode>("tags_any");
  const mode = activeTagMode(filters, pickedMode);
  const patch = (change: Partial<DocumentFilters>) => onChange({ ...filters, ...change });

  const section = (
    name: SectionName,
    icon: IconName,
    label: string,
    children: ReactNode,
    action?: ReactNode,
  ) => (
    <FilterSection
      key={name}
      icon={icon}
      label={label}
      count={countFilters(filters, name)}
      open={openSections.includes(name)}
      onToggle={() =>
        onOpenSectionsChange(
          openSections.includes(name)
            ? openSections.filter((other) => other !== name)
            : [...openSections, name],
        )
      }
      onClear={() => onChange(clearSection(filters, name))}
      action={action}
    >
      {children}
    </FilterSection>
  );

  const storagePathList = {
    searchLabel: t("filters.searchStoragePaths"),
    selected: filters.storage_paths,
    onChange: (ids: number[]) => patch({ storage_paths: ids, no_storage_path: false }),
    notSet: {
      label: t("axes.noStoragePath"),
      checked: filters.no_storage_path,
      onChange: (on: boolean) => patch({ no_storage_path: on, storage_paths: [] }),
    },
  };
  const tagNesting = nestings.find(({ axis }) => axis === "tags");
  const pathNesting = nestings.find(({ axis }) => axis === "storage_path");
  const nestingToggle = (nesting?: AxisNesting) => nesting && (
    <Tooltip title={`${nesting.label}. ${nesting.hint}`}>
      <IconButton
        size="small"
        aria-label={nesting.label}
        aria-pressed={nesting.checked}
        onClick={() => nesting.onChange(!nesting.checked)}
        sx={{ color: nesting.checked ? "primary.main" : "text.secondary" }}
      >
        <MaterialSymbol icon="account_tree" size={iconSize.sm} />
      </IconButton>
    </Tooltip>
  );

  const tagList = {
    selected: filters[mode],
    searchLabel: t("filters.searchTags"),
    // A tagged document is not untagged: asking for both finds nothing.
    onChange: (ids: number[]) => patch({ [mode]: ids, untagged: false }),
  };
  const inboxTags = tags.filter((tag) => tag.is_inbox_tag);
  return (
    <>
      {can("view_tag") &&
        section(
          "inbox",
          "inbox",
          t("filters.inbox"),
          <SwitchRow
            label={t("filters.inboxOnly")}
            // Two inbox tags can sit on one document, so their counts do not add up.
            count={inboxTags.length === 1 ? inboxTags[0].document_count : undefined}
            checked={filters.inbox}
            onChange={(inbox) => patch({ inbox })}
          />,
        )}
      {section(
        "recent",
        "history",
        t("filters.recent"),
        <Box
          role="group"
          aria-label={t("filters.recentChoices")}
          sx={{ display: "flex", flexWrap: "wrap", gap: 0.75 }}
        >
          {RECENT_DAYS.map((days) => {
            const active = filters.added_days === days;
            return (
              <ChoiceChip
                key={days}
                label={t("filters.recentDays", { count: days })}
                active={active}
                onClick={() =>
                  patch(active ? { added_days: null } : { added_days: days, added_from: null, added_to: null })
                }
              />
            );
          })}
        </Box>,
      )}
      {can("view_tag") &&
        section(
          "tags",
          "sell",
          t("filters.tags"),
          <>
            <ToggleButtonGroup
              exclusive
              fullWidth
              size="small"
              value={mode}
              aria-label={t("filters.tagMode")}
              onChange={(_, next: TagMode | null) => {
                if (!next) return;
                setPickedMode(next);
                onChange(switchTagMode(filters, mode, next));
              }}
              sx={{ mb: 1, "& .MuiToggleButton-root": { py: 0.375, textTransform: "none", fontSize: 13 } }}
            >
              <ToggleButton value="tags_any">{t("filters.any")}</ToggleButton>
              <ToggleButton value="tags_all">{t("filters.all")}</ToggleButton>
              <ToggleButton value="tags_none">{t("filters.none")}</ToggleButton>
            </ToggleButtonGroup>
            {tagNesting?.checked ? (
              <TagTree {...tagList} />
            ) : (
              <OptionList options={inboxFirst(tags).map(tagOption)} {...tagList} />
            )}
            <SwitchRow
              label={t("filters.untagged")}
              checked={filters.untagged}
              onChange={(untagged) =>
                patch(
                  untagged
                    ? { untagged, tags_any: [], tags_all: [], tags_none: [] }
                    : { untagged },
                )
              }
            />
          </>,
          nestingToggle(tagNesting),
        )}
      {can("view_correspondent") &&
        section(
          "correspondent",
          "person",
          t("filters.correspondent"),
          <OptionList
            options={correspondents.map(entityOption)}
            selected={filters.correspondents}
            searchLabel={t("filters.searchCorrespondents")}
            onChange={(ids) => patch({ correspondents: ids, no_correspondent: false })}
            notSet={{
              label: t("axes.noCorrespondent"),
              checked: filters.no_correspondent,
              onChange: (on) => patch({ no_correspondent: on, correspondents: [] }),
            }}
          />,
        )}
      {can("view_documenttype") &&
        section(
          "documentType",
          "description",
          t("filters.documentType"),
          <OptionList
            options={documentTypes.map(entityOption)}
            selected={filters.document_types}
            searchLabel={t("filters.searchDocumentTypes")}
            onChange={(ids) => patch({ document_types: ids, no_document_type: false })}
            notSet={{
              label: t("axes.noDocumentType"),
              checked: filters.no_document_type,
              onChange: (on) => patch({ no_document_type: on, document_types: [] }),
            }}
          />,
        )}
      {can("view_storagepath") &&
        section(
          "storagePath",
          "folder",
          t("filters.storagePath"),
          pathNesting?.checked ? (
            <StoragePathTree paths={storagePaths} {...storagePathList} />
          ) : (
            <OptionList options={storagePaths.map(entityOption)} {...storagePathList} />
          ),
          nestingToggle(pathNesting),
        )}
      {section(
        "created",
        "calendar_today",
        t("filters.created"),
        <DateRangeFields
          label={t("filters.created")}
          from={filters.created_from}
          to={filters.created_to}
          onChange={(created_from, created_to) => patch({ created_from, created_to })}
        />,
      )}
      {section(
        "added",
        "schedule",
        t("filters.added"),
        <DateRangeFields
          label={t("filters.added")}
          from={filters.added_from}
          to={filters.added_to}
          onChange={(added_from, added_to) =>
            // Emptying a field that was never a date sets none, and leaves the period alone.
            patch({ added_from, added_to, ...((added_from || added_to) && { added_days: null }) })
          }
        />,
      )}
    </>
  );
}
