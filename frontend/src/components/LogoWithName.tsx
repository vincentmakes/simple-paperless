import Box from "@mui/material/Box";
import { useTheme } from "@mui/material/styles";
import { useTranslation } from "react-i18next";
import { logo } from "@/theme";
import { LogoShapes } from "./LogoMark";
import { WORDMARK } from "./wordmark";

/** The mark with the app's name beside it, "Simple" over "Paperless". */
export default function LogoWithName({ height }: { height: number }) {
  const { t } = useTranslation();
  const sheet = logo.sheet[useTheme().palette.mode];
  return (
    <Box
      component="svg"
      viewBox={WORDMARK.viewBox}
      height={height}
      role="img"
      aria-label={t("appName")}
      sx={{ display: "block", maxWidth: "100%" }}
    >
      <LogoShapes size={height} />
      <g strokeWidth={WORDMARK.strokeWidth} strokeLinejoin="round">
        <path fill={sheet} stroke={sheet} d={WORDMARK.simple} />
        <path fill={logo.leaf} stroke={logo.leaf} d={WORDMARK.paperless} />
      </g>
    </Box>
  );
}
