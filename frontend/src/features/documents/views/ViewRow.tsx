import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import IconButton from "@mui/material/IconButton";
import ListItemIcon from "@mui/material/ListItemIcon";
import ListItemText from "@mui/material/ListItemText";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Typography from "@mui/material/Typography";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import MaterialSymbol, { type IconName } from "@/components/MaterialSymbol";
import { washOn } from "@/lib/color";
import { iconSize, layout, radius } from "@/theme";
import type { SavedView } from "@/types";

export interface ViewRowProps {
  view: SavedView;
  active: boolean;
  /** Somebody else's. */
  shared: boolean;
  onApply: () => void;
  /** Open the app with it, or not any more. For everyone who sees it: it does not change the view. */
  onToggleDefault: () => void;
  /** Absent for what the user may not do. */
  onUpdate?: () => void;
  onRename?: () => void;
  onDelete?: () => void;
  /** More about the open view, under its name. */
  children?: ReactNode;
}

/** One saved view: a click opens it, the menu changes it. */
export default function ViewRow({
  view,
  active,
  shared,
  onApply,
  onToggleDefault,
  onUpdate,
  onRename,
  onDelete,
  children,
}: ViewRowProps) {
  const { t } = useTranslation("documents");
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  const row = useRef<HTMLLIElement>(null);
  // The list may be long, and be opened with the view already chosen by the address.
  // Not when a click chooses it: a row that moves under the pointer is worse.
  const activeAtFirst = useRef(active);
  useEffect(() => {
    // jsdom has no scrollIntoView.
    if (activeAtFirst.current) row.current?.scrollIntoView?.({ block: "nearest" });
  }, []);
  const marks = [
    ...(view.is_default ? [t("views.atStart")] : []),
    ...(shared ? [t("views.shared")] : []),
    ...(view.unsupported > 0 ? [t("views.partly")] : []),
  ];
  const item = (
    icon: IconName,
    label: string,
    action: (() => void) | undefined,
    color?: "error.main",
  ) =>
    action && (
      <MenuItem
        onClick={() => {
          setOpen(false);
          action();
        }}
        sx={{ color }}
      >
        <ListItemIcon sx={{ color: color && "inherit" }}>
          <MaterialSymbol icon={icon} size={iconSize.md} />
        </ListItemIcon>
        <ListItemText>{label}</ListItemText>
      </MenuItem>
    );

  return (
    <Box
      component="li"
      ref={row}
      sx={{
        borderRadius: `${radius.control}px`,
        bgcolor: ({ palette }) =>
          active ? washOn(palette.primary.main, palette.mode) : undefined,
      }}
    >
      <Box sx={{ display: "flex", alignItems: "center" }}>
        <ButtonBase
          onClick={onApply}
          aria-current={active || undefined}
          title={view.name}
          sx={{
            flex: 1,
            minWidth: 0,
            minHeight: { xs: layout.touchTarget + 4, sm: 40 },
            px: 1,
            py: 0.75,
            gap: 1,
            justifyContent: "flex-start",
            textAlign: "start",
            borderRadius: `${radius.control}px`,
            "&:hover": { bgcolor: "action.hover" },
            "&.Mui-focusVisible": { outlineOffset: -2 },
          }}
        >
          <MaterialSymbol
            icon={active ? "bookmark-fill" : "bookmark"}
            size={iconSize.sm}
            color={active ? "primary.main" : "text.secondary"}
          />
          <Box component="span" sx={{ minWidth: 0 }}>
            <Typography
              component="span"
              sx={{
                display: "-webkit-box",
                overflow: "hidden",
                overflowWrap: "anywhere",
                WebkitBoxOrient: "vertical",
                WebkitLineClamp: 2,
                fontSize: { xs: 15, sm: 14 },
                lineHeight: 1.35,
                fontWeight: active ? 600 : 400,
              }}
            >
              {view.name}
            </Typography>
            {marks.length > 0 && (
              <Typography component="span" sx={{ display: "block", fontSize: 12, color: "text.secondary" }}>
                {marks.join(" · ")}
              </Typography>
            )}
          </Box>
        </ButtonBase>
        <IconButton
          size="small"
          aria-label={t("views.actions", { name: view.name })}
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={(event) => {
            setAnchor(event.currentTarget);
            setOpen(true);
          }}
          sx={{ flexShrink: 0, color: "text.secondary" }}
        >
          <MaterialSymbol icon="more_vert" size={iconSize.md} />
        </IconButton>
      </Box>
      {children}
      <Menu anchorEl={anchor} open={open} onClose={() => setOpen(false)}>
        {item("check", t("views.updateToList"), onUpdate)}
        {item("home", view.is_default ? t("views.notAtStart") : t("views.openAtStart"), onToggleDefault)}
        {item("edit", t("views.rename"), onRename)}
        {item("delete", t("common:actions.delete"), onDelete, "error.main")}
      </Menu>
    </Box>
  );
}
