import Box from "@mui/material/Box";
import { alpha } from "@mui/material/styles";

/** A tag's colour, with a rim that keeps one close to the paper visible. */
export default function ColorDot({ color, className }: { color: string; className?: string }) {
  return (
    <Box
      component="span"
      className={className}
      sx={(theme) => ({
        width: 10,
        height: 10,
        borderRadius: "50%",
        flexShrink: 0,
        bgcolor: color || theme.palette.text.disabled,
        boxShadow: `0 0 0 1px ${alpha(theme.palette.text.primary, 0.22)}`,
      })}
    />
  );
}
