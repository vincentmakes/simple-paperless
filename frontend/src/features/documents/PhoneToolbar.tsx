import Badge from "@mui/material/Badge";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import IconButton from "@mui/material/IconButton";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Typography from "@mui/material/Typography";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import MaterialSymbol, { type IconName } from "@/components/MaterialSymbol";
import { useAuth } from "@/hooks/useAuth";
import { iconSize, layout } from "@/theme";
import BottomSheet from "./BottomSheet";
import type { ListControls } from "./listControls";
import { DEFAULT_SORT, type ColumnId, type SortChoice } from "./prefs";
import SwitchRow from "./filters/SwitchRow";
import SearchField from "./SearchField";
import { useColumnLabels } from "./useColumnText";
import { canServerSort } from "./views/viewOrder";

const SORTABLE: readonly ColumnId[] = [
  "created",
  "added",
  "title",
  "correspondent",
  "document_type",
  "storage_path",
  "archive_serial_number",
  "page_count",
];
const NEWEST_FIRST: readonly ColumnId[] = ["created", "added"];

export interface PhoneToolbarProps extends ListControls {
  filterCount: number;
  onOpenFilters: () => void;
  onSortChange: (sort: SortChoice) => void;
  /** Absent when the user may not change documents. */
  onSelect?: () => void;
}

/** Search, filters, and one sheet for grouping, order and the rest. */
export default function PhoneToolbar(props: PhoneToolbarProps) {
  const { t } = useTranslation("documents");
  const { can } = useAuth();
  const labels = useColumnLabels();
  const [open, setOpen] = useState(false);
  const { filterCount, sort, sortIsFallback, serverSorted, axes, groupBy, relevance } = props;
  const sortable = SORTABLE.filter(
    (id) => (id !== "storage_path" || can("view_storagepath")) && (!serverSorted || canServerSort(id)),
  );
  const axis = axes.find((a) => a.key === groupBy);
  const nesting = props.nestings.find((n) => n.axis === groupBy);
  const sortText = sort
    ? t(sort.direction === "asc" ? "sort.ascending" : "sort.descending", { column: labels[sort.column] })
    : t("sort.byRelevance");

  /** Actions close the sheet: their effect is in the list behind it. */
  const act = (run: () => void) => () => {
    setOpen(false);
    run();
  };
  const direction = sort?.direction ?? DEFAULT_SORT.direction;

  return (
    <>
      <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, mr: -0.75 }}>
        <SearchField
          value={props.search}
          onChange={props.onSearchChange}
          sx={{ flex: 1, minWidth: 0, mr: 0.5 }}
        />
        <IconButton
          onClick={props.onOpenFilters}
          aria-label={filterCount ? t("filters.openWithCount", { count: filterCount }) : t("filters.open")}
          sx={{ color: filterCount ? "primary.main" : "text.secondary" }}
        >
          <Badge badgeContent={filterCount} color="primary">
            <MaterialSymbol icon="filter_alt" size={iconSize.lg - 2} />
          </Badge>
        </IconButton>
        <IconButton
          onClick={() => setOpen(true)}
          aria-label={t("view.open")}
          aria-haspopup="dialog"
          sx={{ color: axis ? "primary.main" : "text.secondary" }}
        >
          <MaterialSymbol icon="tune" size={iconSize.lg - 2} />
        </IconButton>
      </Box>
      <Box
        sx={{
          display: "flex",
          justifyContent: "space-between",
          gap: 2,
          mt: 0.75,
          fontSize: 13,
          color: "text.secondary",
        }}
      >
        <Typography role="status" noWrap sx={{ font: "inherit", fontVariantNumeric: "tabular-nums" }}>
          {props.countText}
        </Typography>
        <Typography noWrap sx={{ font: "inherit" }}>
          {sortText}
        </Typography>
      </Box>

      <BottomSheet open={open} onClose={() => setOpen(false)} title={t("view.title")}>
        <Section icon="workspaces" title={t("grid.groupBy")}>
          <Choices
            options={[{ key: null, label: t("grid.noGrouping") }, ...axes]}
            value={groupBy}
            onChange={props.onGroupByChange}
          />
          {nesting && (
            <Box sx={{ mt: 1 }}>
              <SwitchRow
                label={nesting.label}
                hint={nesting.hint}
                checked={nesting.checked}
                onChange={nesting.onChange}
              />
            </Box>
          )}
          {axis && (
            <Box sx={{ display: "flex", gap: 1, mt: 1 }}>
              <Button
                onClick={act(props.onExpandAll)}
                startIcon={<MaterialSymbol icon="unfold_more" size={iconSize.sm} />}
              >
                {t("grid.expandAll")}
              </Button>
              <Button
                onClick={act(props.onCollapseAll)}
                startIcon={<MaterialSymbol icon="unfold_less" size={iconSize.sm} />}
              >
                {t("grid.collapseAll")}
              </Button>
            </Box>
          )}
        </Section>
        <Section icon="sort" title={t("sort.title")}>
          <Choices
            options={[
              ...(relevance ? [{ key: null, label: t("sort.relevance") }] : []),
              ...sortable.map((id) => ({ key: id, label: labels[id] })),
            ]}
            value={sort?.column ?? null}
            onChange={(column) => {
              if (column === null) props.onSortByRelevance();
              else if (column !== sort?.column || sortIsFallback) {
                const newest = NEWEST_FIRST.includes(column as ColumnId);
                props.onSortChange({ column: column as ColumnId, direction: newest ? "desc" : "asc" });
              }
            }}
          />
          <ToggleButtonGroup
            exclusive
            fullWidth
            value={sort ? direction : null}
            disabled={!sort}
            aria-label={t("sort.direction")}
            onChange={(_, next: SortChoice["direction"] | null) => {
              // `null`: the one that is shown already.
              if (sort && (next || sortIsFallback)) {
                props.onSortChange({ ...sort, direction: next ?? sort.direction });
              }
            }}
            sx={{ mt: 1.5, "& .MuiToggleButton-root": { textTransform: "none", gap: 0.75 } }}
          >
            <ToggleButton value="asc">
              <MaterialSymbol icon="arrow_upward" size={iconSize.sm} />
              {t("sort.asc")}
            </ToggleButton>
            <ToggleButton value="desc">
              <MaterialSymbol icon="arrow_downward" size={iconSize.sm} />
              {t("sort.desc")}
            </ToggleButton>
          </ToggleButtonGroup>
        </Section>
        <Box sx={{ display: "flex", gap: 1, p: 2 }}>
          {props.onSelect && (
            <Button
              fullWidth
              variant="outlined"
              onClick={act(props.onSelect)}
              startIcon={<MaterialSymbol icon="checklist" size={iconSize.md} />}
            >
              {t("view.select")}
            </Button>
          )}
          <Button
            fullWidth
            variant="outlined"
            onClick={act(props.onRefresh)}
            startIcon={<MaterialSymbol icon="refresh" size={iconSize.md} />}
          >
            {t("toolbar.refresh")}
          </Button>
        </Box>
      </BottomSheet>
    </>
  );
}

function Section({ icon, title, children }: { icon: IconName; title: string; children: ReactNode }) {
  return (
    <Box component="section" sx={{ p: 2, borderBottom: 1, borderColor: "divider" }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1.25, color: "text.secondary" }}>
        <MaterialSymbol icon={icon} size={iconSize.sm} />
        <Typography component="h3" sx={{ fontSize: 14, fontWeight: 600 }}>
          {title}
        </Typography>
      </Box>
      {children}
    </Box>
  );
}

interface ChoicesProps {
  options: readonly { key: string | null; label: string }[];
  value: string | null;
  onChange: (key: string | null) => void;
}

/** One of a few, as chips to tap. */
function Choices({ options, value, onChange }: ChoicesProps) {
  return (
    <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
      {options.map(({ key, label }) => {
        const chosen = key === value;
        return (
          <Chip
            key={key ?? "none"}
            label={label}
            aria-pressed={chosen}
            color={chosen ? "primary" : "default"}
            variant={chosen ? "filled" : "outlined"}
            onClick={() => onChange(key)}
            sx={{ height: layout.touchTarget, px: 0.75, fontSize: 14 }}
          />
        );
      })}
    </Box>
  );
}
