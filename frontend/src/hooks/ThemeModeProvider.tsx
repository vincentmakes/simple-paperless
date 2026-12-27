import CssBaseline from "@mui/material/CssBaseline";
import { ThemeProvider } from "@mui/material/styles";
import useMediaQuery from "@mui/material/useMediaQuery";
import { useEffect, useMemo, type ReactNode } from "react";
import { buildTheme, surface } from "@/theme";
import { ThemeModeContext, type ThemePreference } from "./useThemeMode";
import { usePrefs } from "./usePrefs";

const PREFERENCES: readonly unknown[] = ["light", "dark", "system"];

export default function ThemeModeProvider({ children }: { children: ReactNode }) {
  const [{ mode: preference }, update] = usePrefs<{ mode: ThemePreference }>(
    "theme",
    { mode: "system" },
    (raw) => (PREFERENCES.includes(raw.mode) ? { mode: raw.mode as ThemePreference } : {}),
  );
  const osDark = useMediaQuery("(prefers-color-scheme: dark)", { noSsr: true });
  const mode = preference === "system" ? (osDark ? "dark" : "light") : preference;
  const theme = useMemo(() => buildTheme(mode), [mode]);

  useEffect(() => {
    document.documentElement.style.colorScheme = mode;
    // The browser's own bar continues the app bar.
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", surface[mode].paper);
  }, [mode]);

  const value = useMemo(
    () => ({
      preference,
      mode,
      setPreference: (next: ThemePreference) => update({ mode: next }),
    }),
    [preference, mode, update],
  );

  return (
    <ThemeModeContext.Provider value={value}>
      <ThemeProvider theme={theme}>
        <CssBaseline />
        {children}
      </ThemeProvider>
    </ThemeModeContext.Provider>
  );
}
