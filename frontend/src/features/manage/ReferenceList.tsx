import Box from "@mui/material/Box";
import Card from "@mui/material/Card";
import IconButton from "@mui/material/IconButton";
import ListItemIcon from "@mui/material/ListItemIcon";
import ListItemText from "@mui/material/ListItemText";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Typography from "@mui/material/Typography";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { treeRow } from "@/components/grid/treeIndent";
import MaterialSymbol from "@/components/MaterialSymbol";
import { formatDate } from "@/lib/dates";
import { iconSize } from "@/theme";
import type { ReferenceKind } from "@/types";
import { lastCorrespondence, rowKey, rowName, type ReferenceRow } from "./referenceRows";
import { DocumentCount, ItemName, type RowActions } from "./ReferenceTable";

interface Props extends RowActions {
  kind: ReferenceKind;
  rows: ReferenceRow[];
  linkDocuments: boolean;
}

/** The entries on a phone: two lines each, three for a storage path, with one menu. */
export default function ReferenceList({ kind, rows, linkDocuments, onAddInside, onEdit, onDelete }: Props) {
  const { t } = useTranslation("manage");
  const [menu, setMenu] = useState<{ anchor: HTMLElement; row: ReferenceRow } | null>(null);
  const [open, setOpen] = useState(false);
  const run = (action: (() => void) | undefined) => () => {
    setOpen(false);
    action?.();
  };
  const edit = menu ? onEdit(menu.row) : undefined;
  const add = menu ? onAddInside(menu.row) : undefined;
  const remove = menu ? onDelete(menu.row) : undefined;

  return (
    <Card component="ul" sx={{ m: 0, p: 0, listStyle: "none" }}>
      {rows.map((row) => {
        const date = row.kind === "item" ? lastCorrespondence(row.item) : null;
        return (
          <Box
            component="li"
            key={rowKey(row)}
            sx={{
              display: "flex",
              alignItems: "center",
              gap: 1,
              minHeight: 68,
              pl: 2,
              pr: 0.75,
              py: 1,
              ...treeRow,
              "&:not(:first-of-type)": { borderTop: 1, borderColor: "divider" },
            }}
          >
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <ItemName row={row}>
                <Box sx={{ display: "flex", flexWrap: "wrap", columnGap: 1, mt: 0.5, color: "text.secondary" }}>
                  <DocumentCount kind={kind} row={row} link={linkDocuments} long />
                  {date && (
                    <Typography variant="body2" component="span">
                      {`· ${formatDate(date)}`}
                    </Typography>
                  )}
                </Box>
              </ItemName>
            </Box>
            {(onAddInside(row) || onEdit(row) || onDelete(row)) && (
              <IconButton
                aria-label={t("actions.more", { name: rowName(row) })}
                aria-haspopup="menu"
                onClick={(event) => {
                  setMenu({ anchor: event.currentTarget, row });
                  setOpen(true);
                }}
                sx={{ color: "text.secondary" }}
              >
                <MaterialSymbol icon="more_vert" size={iconSize.md} />
              </IconButton>
            )}
          </Box>
        );
      })}
      <Menu anchorEl={menu?.anchor} open={open} onClose={() => setOpen(false)}>
        {add && (
          <MenuItem onClick={run(add)}>
            <ListItemIcon>
              <MaterialSymbol icon="add" size={iconSize.md} />
            </ListItemIcon>
            <ListItemText>{t("actions.newHereShort")}</ListItemText>
          </MenuItem>
        )}
        {edit && (
          <MenuItem onClick={run(edit)}>
            <ListItemIcon>
              <MaterialSymbol icon="edit" size={iconSize.md} />
            </ListItemIcon>
            <ListItemText>
              {menu?.row.kind === "folder" ? t("actions.renameFolderShort") : t("actions.editShort")}
            </ListItemText>
          </MenuItem>
        )}
        {remove && (
          <MenuItem onClick={run(remove)} sx={{ color: "error.main" }}>
            <ListItemIcon sx={{ color: "inherit" }}>
              <MaterialSymbol icon="delete" size={iconSize.md} />
            </ListItemIcon>
            <ListItemText>{t("actions.deleteShort")}</ListItemText>
          </MenuItem>
        )}
      </Menu>
    </Card>
  );
}
