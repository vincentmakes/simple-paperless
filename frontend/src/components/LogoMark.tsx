import Box from "@mui/material/Box";
import { useTheme } from "@mui/material/styles";

/** The app's mark: a sheet with a folded corner carrying a leaf. */
export default function LogoMark({ size = 28 }: { size?: number }) {
  const { palette } = useTheme();
  const sheet = palette.primary.main;
  return (
    <Box
      component="svg"
      viewBox="0 0 32 32"
      width={size}
      height={size}
      aria-hidden
      focusable="false"
      sx={{ flexShrink: 0, display: "block" }}
    >
      <path fill={sheet} d="M8 2h11l8 8v16a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V6a4 4 0 0 1 4-4Z" />
      <path fill={palette.background.paper} fillOpacity={0.55} d="M19 2l8 8h-5a3 3 0 0 1-3-3Z" />
      <path
        fill={palette.primary.contrastText}
        d="M9.6 24.4C8.2 17.6 12 13.8 21.6 14c.6 8-3.4 12.2-10.2 10.7Z"
      />
      <path
        fill="none"
        stroke={sheet}
        strokeWidth={1.7}
        strokeLinecap="round"
        d="M9 26c1.8-3.6 4.2-6 7.6-7.8"
      />
    </Box>
  );
}
