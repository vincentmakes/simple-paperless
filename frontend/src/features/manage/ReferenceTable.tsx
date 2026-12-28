import Box from "@mui/material/Box";
import Card from "@mui/material/Card";
import Chip from "@mui/material/Chip";
import IconButton from "@mui/material/IconButton";
import Link from "@mui/material/Link";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import TableSortLabel from "@mui/material/TableSortLabel";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { visuallyHidden } from "@mui/utils";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link as RouterLink } from "react-router";
import { treeIndent, treeRow } from "@/components/grid/treeIndent";
import MaterialSymbol from "@/components/MaterialSymbol";
import TagChip from "@/components/TagChip";
import TreeLines from "@/components/TreeLines";
import { formatDate } from "@/lib/dates";
import { iconSize, typography } from "@/theme";
import type { ReferenceKind } from "@/types";
import { documentsWith } from "./kinds";
import {
  lastCorrespondence,
  rowDocuments,
  rowKey,
  rowName,
  type ReferenceRow,
  type Sort,
  type SortKey,
} from "./referenceRows";
import { useSortColumns } from "./useSortColumns";

export interface RowActions {
  /** Each is `undefined` for what cannot be done to this row, or not by this user. */
  onAddInside: (row: ReferenceRow) => (() => void) | undefined;
  onEdit: (row: ReferenceRow) => (() => void) | undefined;
  onDelete: (row: ReferenceRow) => (() => void) | undefined;
}

interface Props extends RowActions {
  kind: ReferenceKind;
  rows: ReferenceRow[];
  sort: Sort;
  onSort: (key: SortKey) => void;
  /** Whether the counts lead to the document list. */
  linkDocuments: boolean;
}

const FOLDER_ICON = iconSize.sm;
const FOLDER_GAP = 8;
/** An icon button of the table: the icon and its padding. */
const ACTION_WIDTH = iconSize.sm + 16;

/**
 * How an entry is named everywhere on this page: a tag by its chip, a storage path as a folder with
 * its template, each moved in below what it is inside. `children` go below, in line with the name.
 */
export function ItemName({ row, children }: { row: ReferenceRow; children?: ReactNode }) {
  const { t } = useTranslation("manage");
  const { label, level, parent, lines } = row;
  const tag = row.kind === "item" && "color" in row.item ? row.item : null;
  const template = row.kind === "item" && "path" in row.item ? row.item.path : null;
  // Below the name, not below the icon.
  const pl = row.node ? `${FOLDER_ICON + FOLDER_GAP}px` : 0;
  return (
    <Box sx={{ minWidth: 0, pl: treeIndent(level) }}>
      <Box sx={{ position: "relative", display: "flex", alignItems: "center", gap: `${FOLDER_GAP}px`, minWidth: 0 }}>
        <TreeLines lines={lines} />
        {row.node && <MaterialSymbol icon="folder" size={FOLDER_ICON} color="text.secondary" />}
        {tag ? (
          <TagChip tag={tag} sx={{ maxWidth: 280 }} />
        ) : (
          <Typography
            variant="body2"
            component="span"
            noWrap
            title={rowName(row)}
            sx={{ minWidth: 0, fontWeight: 500 }}
          >
            {label}
          </Typography>
        )}
        {parent && (
          <span style={visuallyHidden as React.CSSProperties}>{t("inside", { name: parent })}</span>
        )}
        {tag?.is_inbox_tag && (
          <Chip
            size="small"
            variant="outlined"
            icon={<MaterialSymbol icon="inbox" size={iconSize.xs} />}
            label={t("inbox")}
            sx={{ color: "text.secondary", flexShrink: 0 }}
          />
        )}
      </Box>
      {template !== null && (
        <Typography
          component="div"
          noWrap
          title={template}
          sx={{ pl, fontFamily: typography.fontFamilyMono, fontSize: 12, color: "text.secondary" }}
        >
          {template}
        </Typography>
      )}
      {row.kind === "folder" && (
        <Typography component="div" noWrap sx={{ pl, fontSize: 12, color: "text.secondary" }}>
          {t("storagePaths.folderOnly")}
        </Typography>
      )}
      {children && <Box sx={{ pl }}>{children}</Box>}
    </Box>
  );
}

export default function ReferenceTable({
  kind,
  rows,
  sort,
  onSort,
  linkDocuments,
  onAddInside,
  onEdit,
  onDelete,
}: Props) {
  const { t } = useTranslation("manage");
  const columns = useSortColumns(kind);
  const someRemovable = rows.some((row) => onDelete(row));
  return (
    <Card sx={{ overflow: "hidden" }}>
      <Table size="small" sx={{ tableLayout: "fixed", "& td, & th": { px: 2.5, borderColor: "divider" } }}>
        <TableHead>
          <TableRow sx={{ "& th": { py: 1.25, color: "text.secondary", bgcolor: "action.hover" } }}>
            {columns.map(({ key, label }) => (
              <TableCell
                key={key}
                align={key === "documents" ? "right" : "left"}
                sortDirection={sort.key === key ? sort.direction : false}
                sx={{ width: { name: "auto", documents: 150, lastCorrespondence: 210 }[key] }}
              >
                <TableSortLabel
                  active={sort.key === key}
                  direction={sort.key === key ? sort.direction : "asc"}
                  onClick={() => onSort(key)}
                  IconComponent={SortArrow}
                >
                  {label}
                </TableSortLabel>
              </TableCell>
            ))}
            <TableCell sx={{ width: 130 }}>
              <span style={visuallyHidden as React.CSSProperties}>{t("columns.actions")}</span>
            </TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((row) => {
            const name = rowName(row);
            const add = onAddInside(row);
            const edit = onEdit(row);
            const remove = onDelete(row);
            const date = row.kind === "item" ? lastCorrespondence(row.item) : null;
            const editLabel =
              row.kind === "item"
                ? { short: t("actions.editShort"), full: t("actions.edit", { name }) }
                : { short: t("actions.renameFolderShort"), full: t("actions.renameFolder", { name }) };
            return (
              <TableRow
                key={rowKey(row)}
                hover
                sx={{ "& td": { height: 52, py: 0 }, "&:last-of-type td": { borderBottom: 0 } }}
              >
                <TableCell component="td" sx={treeRow}>
                  <ItemName row={row} />
                </TableCell>
                <TableCell align="right" sx={{ fontVariantNumeric: "tabular-nums" }}>
                  <DocumentCount kind={kind} row={row} link={linkDocuments} />
                </TableCell>
                {kind === "correspondents" && (
                  <TableCell sx={{ color: date ? "text.primary" : "text.secondary" }}>
                    {date ? formatDate(date) : t("never")}
                  </TableCell>
                )}
                <TableCell align="right" padding="none" sx={{ "&&": { pr: 1.5 } }}>
                  <Box sx={{ display: "flex", justifyContent: "flex-end", color: "text.secondary" }}>
                    {add && (
                      <Tooltip title={t("actions.newHereShort")}>
                        <IconButton
                          color="inherit"
                          aria-label={t("actions.newHere", { name })}
                          onClick={add}
                        >
                          <MaterialSymbol icon="add" size={iconSize.sm} />
                        </IconButton>
                      </Tooltip>
                    )}
                    {edit && (
                      <Tooltip title={editLabel.short}>
                        <IconButton color="inherit" aria-label={editLabel.full} onClick={edit}>
                          <MaterialSymbol icon="edit" size={iconSize.sm} />
                        </IconButton>
                      </Tooltip>
                    )}
                    {/* A folder has no "Delete": its other buttons stay in line with those of the rest. */}
                    {!remove && someRemovable && <Box sx={{ width: ACTION_WIDTH, flexShrink: 0 }} />}
                    {remove && (
                      <Tooltip title={t("actions.deleteShort")}>
                        <IconButton
                          color="inherit"
                          aria-label={t("actions.delete", { name })}
                          onClick={remove}
                          sx={{ "&:hover": { color: "error.main" } }}
                        >
                          <MaterialSymbol icon="delete" size={iconSize.sm} />
                        </IconButton>
                      </Tooltip>
                    )}
                  </Box>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </Card>
  );
}

/** MUI turns the icon over for "ascending". */
function SortArrow({ className }: { className?: string }) {
  return <MaterialSymbol icon="arrow_downward" size={iconSize.xs} className={className} sx={{ mx: 0.5 }} />;
}

/** The number of documents, leading to them. `long` spells out what is counted. */
export function DocumentCount({
  kind,
  row,
  link,
  long = false,
}: {
  kind: ReferenceKind;
  row: ReferenceRow;
  link: boolean;
  long?: boolean;
}) {
  const { t } = useTranslation("manage");
  const { count, ids } = rowDocuments(row);
  const text = long ? t("documentCount", { count }) : count;
  if (!link || count === 0) {
    return (
      <Typography variant="body2" component="span" color={count === 0 ? "text.secondary" : undefined}>
        {text}
      </Typography>
    );
  }
  return (
    <Link
      component={RouterLink}
      to={documentsWith(kind, ids)}
      variant="body2"
      underline="hover"
      aria-label={t("showDocuments", { count, name: rowName(row) })}
      sx={{ fontWeight: 500 }}
    >
      {text}
    </Link>
  );
}
