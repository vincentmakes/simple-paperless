import Box from "@mui/material/Box";
import { useTheme } from "@mui/material/styles";
import { LOGO } from "./logo";

/** The app's mark: a sheet with a folded corner carrying a leaf. */
export default function LogoMark({ size = 28 }: { size?: number }) {
  const { palette } = useTheme();
  const sheet = palette.primary.main;
  return (
    <Box
      component="svg"
      viewBox={LOGO.viewBox}
      width={size}
      height={size}
      aria-hidden
      focusable="false"
      sx={{ flexShrink: 0, display: "block" }}
    >
      <path fill={sheet} d={LOGO.sheet} />
      <path fill={palette.background.paper} fillOpacity={0.55} d={LOGO.fold} />
      <path fill={palette.primary.contrastText} d={LOGO.leaf} />
      <path
        fill="none"
        stroke={sheet}
        strokeWidth={LOGO.stemWidth}
        strokeLinecap="round"
        d={LOGO.stem}
      />
    </Box>
  );
}
