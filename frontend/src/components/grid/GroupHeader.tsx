import Box from "@mui/material/Box";
import IconButton from "@mui/material/IconButton";
import Typography from "@mui/material/Typography";
import { useContext, useLayoutEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import MaterialSymbol from "@/components/MaterialSymbol";
import { inkOn } from "@/lib/color";
import { iconSize, layout, radius } from "@/theme";
import { GroupHeaderContext } from "./groupHeaderContext";
import type { GroupedRow, GroupInfo } from "./rowGrouping";
import SelectionCheckbox from "./SelectionCheckbox";

/** Width of the checkbox column, so the group's box lines up with the rows'. */
export const CHECKBOX_COLUMN_WIDTH = 44;

interface GroupHeaderProps {
  info: GroupInfo;
  /** The pinned copy of a header, for the pointer only: the row itself serves everyone else. */
  pinned?: boolean;
  /** The pinned copy has left its place in the list: say where in the tree this is. */
  breadcrumb?: boolean;
}

/** What a group is called where the tree around it is not seen: "Finance/Bank". */
const fullName = ({ ancestors = [], label }: GroupInfo) =>
  [...ancestors.map((ancestor) => ancestor.label), label].join("/");

function indentOf({ ancestors = [] }: GroupInfo) {
  const { phone, desktop, max } = layout.treeIndent;
  const steps = Math.min(ancestors.length, max);
  return { xs: `${steps * phone}px`, sm: `${steps * desktop}px` };
}

/**
 * The folders above the current one. They give way first when there is no room,
 * and a phone shows only the last of them.
 */
function Ancestors({ info: { ancestors = [] } }: { info: GroupInfo }) {
  return (
    <>
      {ancestors.length > 1 && (
        <Typography
          component="span"
          sx={{ display: { sm: "none" }, mr: 0.5, fontSize: 13, color: "text.secondary" }}
        >
          …
        </Typography>
      )}
      {ancestors.map(({ key, label }, i) => (
        <Box
          key={key}
          component="span"
          sx={{
            display: { xs: i === ancestors.length - 1 ? "flex" : "none", sm: "flex" },
            alignItems: "center",
            minWidth: 24,
            flexShrink: 100,
            color: "text.secondary",
          }}
        >
          <Typography component="span" noWrap sx={{ fontSize: 13, minWidth: 0 }}>
            {label}
          </Typography>
          <Box component="span" sx={{ mx: 0.75, fontSize: 13 }}>
            ›
          </Box>
        </Box>
      ))}
    </>
  );
}

/** One group's heading: select all, expand / collapse, the label as a pill, the count. */
export default function GroupHeader({ info, pinned = false, breadcrumb = false }: GroupHeaderProps) {
  const { t } = useTranslation("documents");
  const { toggleGroup, selection } = useContext(GroupHeaderContext);
  const { key, label, color, collapsed, count, selectableIds, folder } = info;
  const name = fullName(info);
  return (
    <Box
      aria-hidden={pinned || undefined}
      onClick={() => toggleGroup(key)}
      sx={{
        display: "flex",
        alignItems: "center",
        height: "100%",
        pl: selection ? 0 : 0.5,
        pr: 1.5,
        bgcolor: "background.default",
        borderBottom: 1,
        borderColor: "divider",
        cursor: "pointer",
        userSelect: "none",
        "&:hover [data-chevron]": { color: "text.primary" },
      }}
    >
      {selection && (
        <Box sx={{ width: CHECKBOX_COLUMN_WIDTH, flexShrink: 0, pl: "12px", display: "flex" }}>
          <SelectionCheckbox
            store={selection}
            ids={selectableIds}
            label={t("grid.selectGroup", { group: name })}
            pointerOnly={pinned}
          />
        </Box>
      )}
      <IconButton
        size="small"
        data-chevron
        tabIndex={pinned ? -1 : undefined}
        aria-expanded={!collapsed}
        aria-label={
          collapsed ? t("grid.expandGroup", { group: name }) : t("grid.collapseGroup", { group: name })
        }
        onClick={(event) => {
          event.stopPropagation();
          toggleGroup(key);
        }}
        sx={{ flexShrink: 0, ml: breadcrumb ? 0 : indentOf(info), mr: 0.5, color: "text.secondary" }}
      >
        <MaterialSymbol
          icon="keyboard_arrow_down"
          size={iconSize.md}
          sx={{ transform: collapsed ? "rotate(-90deg)" : "none", transition: "transform 150ms" }}
        />
      </IconButton>
      {folder && (
        <MaterialSymbol
          icon={collapsed ? "folder" : "folder_open"}
          size={iconSize.sm}
          color="text.secondary"
          sx={{ flexShrink: 0, mr: 0.75 }}
        />
      )}
      {breadcrumb && <Ancestors info={info} />}
      <Typography
        component="span"
        noWrap
        sx={{
          fontSize: 13,
          fontWeight: 600,
          lineHeight: "22px",
          minWidth: 0,
          ...(color && {
            px: 1,
            borderRadius: `${radius.chip}px`,
            bgcolor: color,
            color: inkOn(color),
          }),
          // The padding is for the last letter, which leans out of its box and would be cut off.
          ...(!color && !folder && { color: "text.secondary", fontStyle: "italic", pr: "2px" }),
        }}
      >
        {label}
      </Typography>
      <Typography
        component="span"
        sx={{ ml: 1, fontSize: 13, color: "text.secondary", fontVariantNumeric: "tabular-nums" }}
      >
        {count.toLocaleString()}
      </Typography>
    </Box>
  );
}

/** What the grid renders for a header row. */
export function GroupHeaderRow({ data }: { data?: GroupedRow<unknown> }) {
  const info = (data as { __group?: GroupInfo } | undefined)?.__group;
  const content = useRef<HTMLDivElement>(null);
  const level = info?.ancestors && info.ancestors.length + 1;
  const expanded = info && !info.collapsed;
  // The row element is the grid's, which knows nothing of our levels.
  useLayoutEffect(() => {
    const row = content.current?.closest('[role="row"]');
    if (!row || level === undefined) return;
    row.setAttribute("aria-level", String(level));
    row.setAttribute("aria-expanded", String(expanded));
    return () => {
      row.removeAttribute("aria-level");
      row.removeAttribute("aria-expanded");
    };
  }, [level, expanded]);
  return info ? (
    <Box ref={content} sx={{ height: "100%" }}>
      <GroupHeader info={info} />
    </Box>
  ) : null;
}
