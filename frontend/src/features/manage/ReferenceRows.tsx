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
import { treeIndent } from "@/components/grid/treeIndent";
import MaterialSymbol from "@/components/MaterialSymbol";
import { formatDate } from "@/lib/dates";
import { iconSize } from "@/theme";
import type { ReferenceKind } from "@/types";
import { lastCorrespondence, type ReferenceItem, type ReferenceRow } from "./referenceRows";
import { DocumentCount, ItemName, type RowActions } from "./ReferenceTable";

interface Props extends RowActions {
  kind: ReferenceKind;
  rows: ReferenceRow[];
  linkDocuments: boolean;
}

/** The entries on a phone: two lines each, with one menu. */
export default function ReferenceRows({ kind, rows, linkDocuments, onEdit, onDelete }: Props) {
  const { t } = useTranslation("manage");
  const [menu, setMenu] = useState<{ anchor: HTMLElement; item: ReferenceItem } | null>(null);
  const [open, setOpen] = useState(false);
  const run = (action: (() => void) | undefined) => () => {
    setOpen(false);
    action?.();
  };
  const edit = menu ? onEdit(menu.item) : undefined;
  const remove = menu ? onDelete(menu.item) : undefined;

  return (
    <Card component="ul" sx={{ m: 0, p: 0, listStyle: "none" }}>
      {rows.map((row) => {
        const { item, level } = row;
        const date = lastCorrespondence(item);
        return (
          <Box
            component="li"
            key={item.id}
            sx={{
              display: "flex",
              alignItems: "center",
              gap: 1,
              minHeight: 68,
              pl: 2,
              pr: 0.75,
              py: 1,
              "&:not(:first-of-type)": { borderTop: 1, borderColor: "divider" },
            }}
          >
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Box sx={{ display: "flex", minWidth: 0 }}>
                <ItemName row={row} />
              </Box>
              <Box sx={{ display: "flex", flexWrap: "wrap", columnGap: 1, mt: 0.5, pl: treeIndent(level), color: "text.secondary" }}>
                <DocumentCount kind={kind} item={item} link={linkDocuments} long />
                {date && (
                  <Typography variant="body2" component="span">
                    {`· ${formatDate(date)}`}
                  </Typography>
                )}
              </Box>
            </Box>
            {(onEdit(item) || onDelete(item)) && (
              <IconButton
                aria-label={t("actions.more", { name: item.name })}
                aria-haspopup="menu"
                onClick={(event) => {
                  setMenu({ anchor: event.currentTarget, item });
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
        {edit && (
          <MenuItem onClick={run(edit)}>
            <ListItemIcon>
              <MaterialSymbol icon="edit" size={iconSize.md} />
            </ListItemIcon>
            <ListItemText>{t("actions.editShort")}</ListItemText>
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
