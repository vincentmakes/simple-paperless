import { useTheme } from "@mui/material/styles";
import useMediaQuery from "@mui/material/useMediaQuery";

/** Below 600px: bottom navigation, stacked rows, full-screen dialogs. */
export function useIsPhone(): boolean {
  return useMediaQuery(useTheme().breakpoints.down("sm"), { noSsr: true });
}

/** Below 900px: no room for a sidebar beside the content. */
export function useIsCompact(): boolean {
  return useMediaQuery(useTheme().breakpoints.down("md"), { noSsr: true });
}
