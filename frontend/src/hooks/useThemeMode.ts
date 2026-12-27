import { createContext, useContext } from "react";
import type { ThemeMode } from "@/theme/tokens";

export type ThemePreference = ThemeMode | "system";

export interface ThemeModeValue {
  /** What the user chose. */
  preference: ThemePreference;
  /** What is on screen. */
  mode: ThemeMode;
  setPreference: (preference: ThemePreference) => void;
}

export const ThemeModeContext = createContext<ThemeModeValue | null>(null);

export function useThemeMode(): ThemeModeValue {
  const value = useContext(ThemeModeContext);
  if (!value) throw new Error("useThemeMode needs a ThemeModeProvider");
  return value;
}
