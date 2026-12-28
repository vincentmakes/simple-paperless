import Box from "@mui/material/Box";
import { useTheme } from "@mui/material/styles";
import { logo } from "@/theme";
import { LOGO, logoForm } from "./logo";

/** The app's mark: an outlined document with a leaf over its lower corner. */
export default function LogoMark({ size = 28 }: { size?: number }) {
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
      <LogoShapes size={size} />
    </Box>
  );
}

/** The mark inside an `svg` of the caller. `size` in px chooses its form. */
export function LogoShapes({ size }: { size: number }) {
  const sheet = logo.sheet[useTheme().palette.mode];
  const { hasLines, outlineStroke } = logoForm(size);
  return (
    <>
      <path
        fill={sheet}
        stroke={sheet}
        strokeWidth={outlineStroke}
        strokeLinejoin="round"
        d={LOGO.outline}
      />
      {hasLines && (
        <path
          fill="none"
          stroke={sheet}
          strokeOpacity={LOGO.lineOpacity}
          strokeWidth={LOGO.lineWidth}
          strokeLinecap="round"
          d={LOGO.lines}
        />
      )}
      <path fill={logo.leaf} d={LOGO.leaf} />
    </>
  );
}
