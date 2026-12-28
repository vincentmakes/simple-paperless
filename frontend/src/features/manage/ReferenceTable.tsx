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
import { useTranslation } from "react-i18next";
import { Link as RouterLink } from "react-router";
import { treeIndent } from "@/components/grid/treeIndent";
import MaterialSymbol from "@/components/MaterialSymbol";
import TagChip from "@/components/TagChip";
import { formatDate } from "@/lib/dates";
import { iconSize, typography } from "@/theme";
import type { ReferenceKind } from "@/types";
import { documentsWith } from "./kinds";
import {
  lastCorrespondence,
  type ReferenceItem,
  type ReferenceRow,
  type Sort,
  type SortKey,
} from "./referenceRows";
import { useSortColumns } from "./useSortColumns";

export interface RowActions {
  /** `undefined` for an entry the user may not change. */
  onEdit: (item: ReferenceItem) => (() => void) | undefined;
  onDelete: (item: ReferenceItem) => (() => void) | undefined;
}

interface Props extends RowActions {
  kind: ReferenceKind;
  rows: ReferenceRow[];
  sort: Sort;
  onSort: (key: SortKey) => void;
  /** Whether the counts lead to the document list. */
  linkDocuments: boolean;
}

/**
 * How an entry is named everywhere on this page: a tag by its chip, moved in below its parent, and
 * a storage path with its template.
 */
export function ItemName({ row: { item, level, parent } }: { row: ReferenceRow }) {
  const { t } = useTranslation("manage");
  if (!("color" in item)) {
    const name = (
      <Typography variant="body2" component="span" noWrap title={item.name} sx={{ fontWeight: 500 }}>
        {item.name}
      </Typography>
    );
    if (!("path" in item)) return name;
    return (
      <Box sx={{ display: "grid", minWidth: 0 }}>
        {name}
        <Typography
          component="span"
          noWrap
          title={item.path}
          sx={{ fontFamily: typography.fontFamilyMono, fontSize: 12, color: "text.secondary" }}
        >
          {item.path}
        </Typography>
      </Box>
    );
  }
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1, minWidth: 0, pl: treeIndent(level) }}>
      <TagChip tag={item} sx={{ maxWidth: 280 }} />
      {parent && (
        <span style={visuallyHidden as React.CSSProperties}>{t("tags.inside", { name: parent })}</span>
      )}
      {item.is_inbox_tag && (
        <Chip
          size="small"
          variant="outlined"
          icon={<MaterialSymbol icon="inbox" size={iconSize.xs} />}
          label={t("inbox")}
          sx={{ color: "text.secondary", flexShrink: 0 }}
        />
      )}
    </Box>
  );
}

export default function ReferenceTable({
  kind,
  rows,
  sort,
  onSort,
  linkDocuments,
  onEdit,
  onDelete,
}: Props) {
  const { t } = useTranslation("manage");
  const columns = useSortColumns(kind);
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
            const { item } = row;
            const edit = onEdit(item);
            const remove = onDelete(item);
            const date = lastCorrespondence(item);
            return (
              <TableRow
                key={item.id}
                hover
                sx={{ "& td": { height: 52, py: 0 }, "&:last-of-type td": { borderBottom: 0 } }}
              >
                <TableCell component="td" sx={{ overflow: "hidden" }}>
                  <ItemName row={row} />
                </TableCell>
                <TableCell align="right" sx={{ fontVariantNumeric: "tabular-nums" }}>
                  <DocumentCount kind={kind} item={item} link={linkDocuments} />
                </TableCell>
                {kind === "correspondents" && (
                  <TableCell sx={{ color: date ? "text.primary" : "text.secondary" }}>
                    {date ? formatDate(date) : t("never")}
                  </TableCell>
                )}
                <TableCell align="right" padding="none" sx={{ "&&": { pr: 1.5 } }}>
                  <Box sx={{ display: "flex", justifyContent: "flex-end", color: "text.secondary" }}>
                    {edit && (
                      <Tooltip title={t("actions.editShort")}>
                        <IconButton
                          color="inherit"
                          aria-label={t("actions.edit", { name: item.name })}
                          onClick={edit}
                        >
                          <MaterialSymbol icon="edit" size={iconSize.sm} />
                        </IconButton>
                      </Tooltip>
                    )}
                    {remove && (
                      <Tooltip title={t("actions.deleteShort")}>
                        <IconButton
                          color="inherit"
                          aria-label={t("actions.delete", { name: item.name })}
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
  item,
  link,
  long = false,
}: {
  kind: ReferenceKind;
  item: ReferenceItem;
  link: boolean;
  long?: boolean;
}) {
  const { t } = useTranslation("manage");
  const count = item.document_count;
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
      to={documentsWith(kind, item.id)}
      variant="body2"
      underline="hover"
      aria-label={t("showDocuments", { count, name: item.name })}
      sx={{ fontWeight: 500 }}
    >
      {text}
    </Link>
  );
}
