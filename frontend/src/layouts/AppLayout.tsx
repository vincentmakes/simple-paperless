import AppBar from "@mui/material/AppBar";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Fab from "@mui/material/Fab";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { alpha } from "@mui/material/styles";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { NavLink, Outlet, useLocation, useMatch } from "react-router";
import LoadingState from "@/components/LoadingState";
import LogoMark from "@/components/LogoMark";
import MaterialSymbol, { type IconName } from "@/components/MaterialSymbol";
import RotateProvider from "@/features/documents/RotateProvider";
import { UploadProvider, useUpload } from "@/features/upload/UploadProvider";
import { AppStartContext, type AppStart } from "@/hooks/appStart";
import ReferenceDataProvider from "@/hooks/ReferenceDataProvider";
import { useAuth } from "@/hooks/useAuth";
import { useNotify } from "@/hooks/useNotify";
import { useOnReturn } from "@/hooks/useOnReturn";
import { useReferenceData } from "@/hooks/useReferenceData";
import { useThemeMode } from "@/hooks/useThemeMode";
import { useIsCompact, useIsPhone } from "@/hooks/useViewport";
import { iconSize, layout, radius } from "@/theme";
import UserMenu from "./UserMenu";

interface NavItem {
  to: string;
  label: string;
  icon: IconName;
  activeIcon: IconName;
}

const CONTENT_ID = "content";

function useNavItems(): Record<"documents" | "manage" | "settings", NavItem> {
  const { t } = useTranslation();
  return {
    documents: {
      to: "/documents",
      label: t("nav.documents"),
      icon: "description",
      activeIcon: "description-fill",
    },
    manage: { to: "/manage", label: t("nav.manage"), icon: "sell", activeIcon: "sell-fill" },
    settings: {
      to: "/settings",
      label: t("nav.settings"),
      icon: "settings",
      activeIcon: "settings-fill",
    },
  };
}

/** Frame around every signed-in page: navigation, upload, and the session's data. */
export default function AppLayout() {
  const notify = useNotify();
  // A change of language makes a new `notify`, and is no reason to clear anything.
  const latestNotify = useRef(notify);
  useEffect(() => {
    latestNotify.current = notify;
  });
  // The messages are shown further up and would outlive it: they name documents, and offer to undo
  // a change. In a tab in the background they stay until someone looks at it.
  useEffect(() => () => latestNotify.current.clear(), []);
  // It goes with the session: whoever signs in next has a start of their own.
  const [starting, setStarting] = useState(true);
  const start = useMemo<AppStart>(
    () => ({ pending: starting, done: () => setStarting(false) }),
    [starting],
  );
  return (
    <AppStartContext.Provider value={start}>
      <ReferenceDataProvider>
        <UploadProvider>
          <RotateProvider>
            <Shell />
          </RotateProvider>
        </UploadProvider>
      </ReferenceDataProvider>
    </AppStartContext.Provider>
  );
}

function Shell() {
  const isPhone = useIsPhone();
  // On a phone an open document covers the bars: keep focus out of them too.
  const covered = useMatch("/documents/:id") !== null && isPhone;
  // The list of documents does this itself, with the documents, also below an open one.
  const onDocuments = useMatch("/documents/*") !== null;
  return (
    <Box sx={{ display: "flex", flexDirection: "column", height: "100dvh", overflow: "hidden" }}>
      {!onDocuments && <RefreshOnReturn />}
      <SkipLink />
      <Box inert={covered} sx={{ flexShrink: 0 }}>
        {isPhone ? <PhoneTopBar /> : <TopBar />}
      </Box>
      <Box
        component="main"
        id={CONTENT_ID}
        tabIndex={-1}
        sx={{
          position: "relative",
          flex: 1,
          minHeight: 0,
          pl: "env(safe-area-inset-left)",
          pr: "env(safe-area-inset-right)",
          "&:focus-visible": { outline: "none" },
        }}
      >
        <Suspense fallback={<LoadingState />}>
          <Outlet />
        </Suspense>
        {isPhone && <UploadFab />}
      </Box>
      {isPhone && (
        <Box inert={covered} sx={{ flexShrink: 0 }}>
          <BottomNav />
        </Box>
      )}
    </Box>
  );
}

/** A component and not a hook, because it is not on every page. */
function RefreshOnReturn() {
  const { refresh } = useReferenceData();
  useOnReturn(() => void refresh());
  return null;
}

function SkipLink() {
  const { t } = useTranslation();
  return (
    <Button
      href={`#${CONTENT_ID}`}
      variant="contained"
      onClick={(event) => {
        // Focus only: a hash in the address would be a history entry.
        event.preventDefault();
        document.getElementById(CONTENT_ID)?.focus();
      }}
      sx={{
        position: "absolute",
        top: 8,
        left: 8,
        zIndex: "tooltip",
        "&:not(:focus)": { transform: "translateY(-200%)" },
      }}
    >
      {t("nav.skipToContent")}
    </Button>
  );
}

function TopBar() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const { openUpload } = useUpload();
  const { mode, setPreference } = useThemeMode();
  const isCompact = useIsCompact();
  const items = useNavItems();
  const toggleLabel = mode === "dark" ? t("theme.switchToLight") : t("theme.switchToDark");

  return (
    <AppBar position="static" sx={{ flexShrink: 0 }}>
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 1,
          height: layout.appBarHeight,
          px: { sm: 2, md: 3 },
        }}
      >
        <LogoMark />
        {!isCompact && (
          <Typography
            component="span"
            sx={{ fontWeight: 650, fontSize: "1.0625rem", letterSpacing: "-0.015em" }}
          >
            {t("appName")}
          </Typography>
        )}
        <Box
          component="nav"
          aria-label={t("nav.primary")}
          sx={{ display: "flex", gap: 0.5, ml: { sm: 1, md: 3 }, flex: 1 }}
        >
          {[items.documents, items.manage].map((item) => (
            <TopNavLink key={item.to} item={item} />
          ))}
        </Box>
        {can("add_document") && (
          <Button
            variant="contained"
            onClick={() => openUpload()}
            startIcon={<MaterialSymbol icon="upload" size={iconSize.sm} />}
            sx={{ mr: 1 }}
          >
            {t("nav.upload")}
          </Button>
        )}
        <Tooltip title={toggleLabel}>
          <IconButton
            aria-label={toggleLabel}
            onClick={() => setPreference(mode === "dark" ? "light" : "dark")}
            sx={{ color: "text.secondary" }}
          >
            <MaterialSymbol
              icon={mode === "dark" ? "light_mode" : "dark_mode"}
              size={iconSize.md}
            />
          </IconButton>
        </Tooltip>
        <UserMenu />
      </Box>
    </AppBar>
  );
}

function TopNavLink({ item }: { item: NavItem }) {
  const active = useIsActive(item);
  return (
    <Button
      component={NavLink}
      to={item.to}
      startIcon={
        <MaterialSymbol icon={active ? item.activeIcon : item.icon} size={iconSize.md} />
      }
      sx={(theme) => ({
        px: 1.5,
        color: active ? "primary.main" : "text.secondary",
        bgcolor: active ? alpha(theme.palette.primary.main, 0.12) : "transparent",
        "&:hover": {
          color: active ? "primary.main" : "text.primary",
          bgcolor: active ? alpha(theme.palette.primary.main, 0.18) : "action.hover",
        },
      })}
    >
      {item.label}
    </Button>
  );
}

function useIsActive({ to }: NavItem): boolean {
  const { pathname } = useLocation();
  return pathname === to || pathname.startsWith(`${to}/`);
}

function PhoneTopBar() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const current = Object.values(useNavItems()).find(
    ({ to }) => pathname === to || pathname.startsWith(`${to}/`),
  );
  return (
    <AppBar position="static" sx={{ flexShrink: 0, pt: "env(safe-area-inset-top)" }}>
      <Box
        sx={{ display: "flex", alignItems: "center", gap: 1.25, height: layout.appBarHeight, px: 2 }}
      >
        <LogoMark size={26} />
        <Typography variant="h6" component="span" noWrap sx={{ flex: 1, minWidth: 0 }}>
          {current?.label ?? t("appName")}
        </Typography>
        <UserMenu />
      </Box>
    </AppBar>
  );
}

function BottomNav() {
  const { t } = useTranslation();
  return (
    <Box
      component="nav"
      aria-label={t("nav.primary")}
      sx={{
        display: "flex",
        flexShrink: 0,
        bgcolor: "background.paper",
        borderTop: 1,
        borderColor: "divider",
        pb: "env(safe-area-inset-bottom)",
      }}
    >
      {Object.values(useNavItems()).map((item) => (
        <BottomNavLink key={item.to} item={item} />
      ))}
    </Box>
  );
}

function BottomNavLink({ item }: { item: NavItem }) {
  const active = useIsActive(item);
  return (
    <Box
      component={NavLink}
      to={item.to}
      sx={(theme) => ({
        flex: 1,
        height: layout.bottomNavHeight,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 0.25,
        textDecoration: "none",
        color: active ? "primary.main" : "text.secondary",
        "&:focus-visible": { outlineOffset: -4 },
        "& > span:first-of-type": {
          display: "grid",
          placeItems: "center",
          width: 56,
          height: 28,
          borderRadius: `${radius.pill}px`,
          bgcolor: active ? alpha(theme.palette.primary.main, 0.14) : "transparent",
          transition: theme.transitions.create("background-color"),
        },
      })}
    >
      <span>
        <MaterialSymbol icon={active ? item.activeIcon : item.icon} size={iconSize.lg - 2} />
      </span>
      <Typography component="span" sx={{ fontSize: 12, lineHeight: 1.2, fontWeight: active ? 600 : 500 }}>
        {item.label}
      </Typography>
    </Box>
  );
}

function UploadFab() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const { openUpload } = useUpload();
  // Over an open document it would cover the document's own controls.
  const { pathname } = useLocation();
  if (pathname !== "/documents" || !can("add_document")) return null;
  return (
    <Fab
      color="primary"
      aria-label={t("nav.uploadDocuments")}
      onClick={() => openUpload()}
      sx={{ position: "absolute", right: 16, bottom: 16, borderRadius: 4, boxShadow: 4 }}
    >
      <MaterialSymbol icon="upload" size={iconSize.lg} />
    </Fab>
  );
}
