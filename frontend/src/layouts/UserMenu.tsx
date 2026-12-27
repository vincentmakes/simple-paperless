import Avatar from "@mui/material/Avatar";
import Box from "@mui/material/Box";
import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import ListItemIcon from "@mui/material/ListItemIcon";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Typography from "@mui/material/Typography";
import { alpha } from "@mui/material/styles";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import MaterialSymbol from "@/components/MaterialSymbol";
import { useBootstrap } from "@/hooks/useAuth";
import { useSignOut } from "@/hooks/useSignOut";
import { iconSize } from "@/theme";

/** "Alex Doe" → "AD", "alex" → "A". */
function initials(name: string): string {
  const words = name.trim().split(/\s+/);
  const letters = words.length > 1 ? [words[0], words[words.length - 1]] : words;
  return letters.map((w) => [...w][0] ?? "").join("").toLocaleUpperCase();
}

export default function UserMenu() {
  const { t } = useTranslation();
  const { user, paperless } = useBootstrap();
  const signOut = useSignOut();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const close = () => setAnchor(null);
  const name = user.display_name || user.username;

  return (
    <>
      <IconButton
        onClick={(event) => setAnchor(event.currentTarget)}
        aria-label={t("userMenu.open", { name })}
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        sx={{ p: 0.5 }}
      >
        <Avatar
          sx={(theme) => ({
            width: 32,
            height: 32,
            fontSize: 13,
            fontWeight: 600,
            color: "primary.main",
            bgcolor: alpha(theme.palette.primary.main, 0.14),
          })}
        >
          {initials(name)}
        </Avatar>
      </IconButton>
      <Menu
        anchorEl={anchor}
        open={anchor !== null}
        onClose={close}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
        slotProps={{ paper: { sx: { width: 264, mt: 0.5 } } }}
      >
        <Box component="li" role="presentation" sx={{ px: 2, pt: 0.5, pb: 1.5 }}>
          <Typography variant="subtitle2" noWrap>
            {name}
          </Typography>
          <Typography variant="body2" color="text.secondary" noWrap>
            {paperless.host}
          </Typography>
        </Box>
        <Divider component="li" sx={{ mb: 1 }} />
        <MenuItem component={Link} to="/settings" onClick={close}>
          <ListItemIcon>
            <MaterialSymbol icon="settings" size={iconSize.md} />
          </ListItemIcon>
          {t("nav.settings")}
        </MenuItem>
        <MenuItem
          component="a"
          href={paperless.url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={close}
        >
          <ListItemIcon>
            <MaterialSymbol icon="open_in_new" size={iconSize.md} />
          </ListItemIcon>
          {t("userMenu.openPaperless")}
        </MenuItem>
        <MenuItem
          onClick={() => {
            close();
            void signOut();
          }}
        >
          <ListItemIcon>
            <MaterialSymbol icon="logout" size={iconSize.md} />
          </ListItemIcon>
          {t("userMenu.signOut")}
        </MenuItem>
        <Divider component="li" />
        <Typography
          component="li"
          role="presentation"
          variant="caption"
          color="text.secondary"
          sx={{ px: 2, pt: 0.5, pb: 0.5 }}
        >
          {t("userMenu.version", { version: __APP_VERSION__ })}
        </Typography>
      </Menu>
    </>
  );
}
