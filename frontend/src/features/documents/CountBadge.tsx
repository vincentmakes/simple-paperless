import Box from "@mui/material/Box";
import { radius } from "@/theme";

/** A small filled number, e.g. how many filters are active. */
export default function CountBadge({ count, label }: { count: number; label?: string }) {
  return (
    <Box
      component="span"
      role={label ? "img" : undefined}
      aria-label={label}
      sx={{
        display: "inline-grid",
        placeItems: "center",
        flexShrink: 0,
        minWidth: 18,
        height: 18,
        px: 0.5,
        borderRadius: `${radius.pill}px`,
        bgcolor: "primary.main",
        color: "primary.contrastText",
        fontSize: 11,
        fontWeight: 700,
        lineHeight: 1,
        fontVariantNumeric: "tabular-nums",
      }}
    >
      {count}
    </Box>
  );
}
