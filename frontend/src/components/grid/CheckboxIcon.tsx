import Box from "@mui/material/Box";
import MaterialSymbol, { type IconName } from "@/components/MaterialSymbol";

/** A checkbox drawn like the grid's own, so all of them on the page match. */
export default function CheckboxIcon({ icon, size = 16 }: { icon?: IconName; size?: number }) {
  return (
    <Box
      component="span"
      sx={{
        display: "grid",
        placeItems: "center",
        flexShrink: 0,
        width: size,
        height: size,
        borderRadius: "4px",
        border: 1,
        borderColor: icon ? "primary.main" : "text.secondary",
        bgcolor: icon ? "primary.main" : "transparent",
        color: "background.paper",
      }}
    >
      {icon && <MaterialSymbol icon={icon} size={size - 2} />}
    </Box>
  );
}
