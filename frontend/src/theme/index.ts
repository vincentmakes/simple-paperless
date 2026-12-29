import { alpha, createTheme, type Shadows, type Theme } from "@mui/material/styles";
import { inkOn, washOn } from "@/lib/color";
import {
  brand,
  divider,
  layout,
  motion,
  radius,
  shadow,
  STATUS_COLORS,
  surface,
  text,
  typography,
  type ThemeMode,
} from "./tokens";

/** MUI's 25 elevations, mapped onto the three shadows of the design. */
const shadows = Array.from({ length: 25 }, (_, level) =>
  level === 0 ? "none" : level <= 2 ? shadow.low : level <= 12 ? shadow.mid : shadow.high,
) as Shadows;

/** The MUI theme for one mode. Components read colours from it, never from hex. */
export function buildTheme(mode: ThemeMode): Theme {
  const status = STATUS_COLORS[mode];
  const heading = {
    fontWeight: typography.headingWeight,
    letterSpacing: typography.headingTracking,
  };

  const theme = createTheme({
    palette: {
      mode,
      // Derive a contrastText that reaches AA, not MUI's default of 3:1.
      contrastThreshold: 4.5,
      primary: { main: mode === "dark" ? brand.primaryLight : brand.primary },
      // The one status colour that is the fill of a button in a view: "Remove from inbox".
      success: { main: status.success, contrastText: inkOn(status.success) },
      warning: { main: status.warning },
      error: { main: status.error },
      info: { main: status.info },
      background: surface[mode],
      text: text[mode],
      divider: divider[mode],
    },
    shadows,
    shape: { borderRadius: radius.control },
    typography: {
      fontFamily: typography.fontFamily,
      h1: heading,
      h2: heading,
      h3: heading,
      h4: { ...heading, fontSize: "1.75rem" },
      h5: { ...heading, fontSize: "1.375rem" },
      h6: { ...heading, fontSize: "1.0625rem" },
      subtitle1: { fontWeight: 600 },
      subtitle2: { fontWeight: 600 },
      button: { textTransform: "none", fontWeight: 600 },
    },
    transitions: {
      duration: {
        shortest: motion.fast,
        shorter: motion.fast,
        short: motion.standard,
        standard: motion.standard,
        complex: motion.standard,
        enteringScreen: motion.standard,
        leavingScreen: motion.fast,
      },
    },
  });

  const phone = theme.breakpoints.down("sm");
  const ring = { outline: `2px solid ${theme.palette.primary.main}`, outlineOffset: 2 };
  const surfaceBorder = `1px solid ${theme.palette.divider}`;

  const statusWash = (color: string) => ({
    backgroundColor: washOn(color, mode),
    color: theme.palette.text.primary,
  });

  theme.components = {
    MuiCssBaseline: {
      styleOverrides: {
        "html, body, #root": { height: "100%" },
        body: {
          WebkitTapHighlightColor: "transparent",
          textSizeAdjust: "100%",
          overscrollBehaviorY: "none",
        },
        ":focus-visible": ring,
        "::selection": { backgroundColor: alpha(theme.palette.primary.main, 0.28) },
        "@media (prefers-reduced-motion: reduce)": {
          "*, *::before, *::after": {
            animationDuration: "0.01ms !important",
            animationIterationCount: "1 !important",
            transitionDuration: "0.01ms !important",
            scrollBehavior: "auto !important",
          },
        },
      },
    },
    MuiButtonBase: {
      styleOverrides: { root: { "&.Mui-focusVisible": ring } },
    },
    // The dark theme separates surfaces by border, not by MUI's lightening overlay.
    MuiPaper: { styleOverrides: { root: { backgroundImage: "none" } } },
    MuiAppBar: {
      defaultProps: { elevation: 0, color: "inherit" },
      styleOverrides: {
        root: {
          backgroundColor: theme.palette.background.paper,
          color: theme.palette.text.primary,
          borderBottom: surfaceBorder,
        },
      },
    },
    MuiCard: {
      defaultProps: { variant: "outlined" },
      styleOverrides: { root: { borderRadius: radius.surface } },
    },
    MuiDialog: {
      styleOverrides: {
        paper: { borderRadius: radius.surface, border: surfaceBorder },
        paperFullScreen: { borderRadius: 0, border: 0 },
      },
    },
    MuiMenu: { styleOverrides: { paper: { border: surfaceBorder } } },
    MuiAutocomplete: {
      styleOverrides: { paper: { border: surfaceBorder, boxShadow: shadow.mid } },
    },
    MuiPopover: { styleOverrides: { paper: { border: surfaceBorder } } },
    MuiButton: {
      // The ring shows focus; the pulsing ripple would only repeat it.
      defaultProps: { disableElevation: true, disableFocusRipple: true },
      styleOverrides: { root: { [phone]: { minHeight: layout.touchTarget } } },
    },
    MuiIconButton: {
      defaultProps: { disableFocusRipple: true },
      styleOverrides: {
        root: {
          borderRadius: radius.control,
          // The buttons inside an Autocomplete field keep their own size.
          [phone]: {
            "&:not(.MuiAutocomplete-popupIndicator, .MuiAutocomplete-clearIndicator)": {
              minWidth: layout.touchTarget,
              minHeight: layout.touchTarget,
            },
          },
        },
      },
    },
    MuiToggleButton: {
      styleOverrides: {
        root: {
          color: theme.palette.text.secondary,
          "&.Mui-selected": {
            color: theme.palette.primary.main,
            backgroundColor: alpha(theme.palette.primary.main, mode === "dark" ? 0.18 : 0.1),
          },
          [phone]: { minHeight: layout.touchTarget },
        },
      },
    },
    MuiMenuItem: {
      styleOverrides: {
        root: { fontSize: "0.9375rem", [phone]: { minHeight: layout.touchTarget } },
      },
    },
    MuiAlert: {
      styleOverrides: {
        standardSuccess: statusWash(status.success),
        standardWarning: statusWash(status.warning),
        standardError: statusWash(status.error),
        standardInfo: statusWash(status.info),
      },
    },
    MuiChip: { styleOverrides: { root: { borderRadius: radius.chip } } },
    // Labels are static: always on the border, the outline always open for
    // them. Nothing transitions, so no browser draws the border through one.
    MuiInputLabel: { defaultProps: { shrink: true } },
    MuiOutlinedInput: { defaultProps: { notched: true } },
    MuiTooltip: { defaultProps: { arrow: true, enterDelay: 400 } },
  };
  return theme;
}

export * from "./tokens";
