import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import type { ReactNode } from "react";
import MaterialSymbol, { type IconName } from "@/components/MaterialSymbol";
import { iconSize } from "@/theme";

interface Props {
  icon: IconName;
  iconColor?: string;
  name: string;
  detail: ReactNode;
  detailColor?: string;
  action?: ReactNode;
  /** Under the text, e.g. a progress bar. */
  children?: ReactNode;
}

/** One file in a list of files. */
export default function FileRow({
  icon,
  iconColor = "text.secondary",
  name,
  detail,
  detailColor = "text.secondary",
  action,
  children,
}: Props) {
  return (
    <Box
      component="li"
      sx={{
        display: "flex",
        alignItems: "center",
        gap: 1.5,
        minHeight: 52,
        py: 0.75,
        "&:not(:first-of-type)": { borderTop: 1, borderColor: "divider" },
      }}
    >
      <MaterialSymbol icon={icon} size={iconSize.lg - 2} color={iconColor} />
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="body2" noWrap title={name} sx={{ fontWeight: 500 }}>
          {name}
        </Typography>
        <Typography
          variant="caption"
          component="p"
          color={detailColor}
          sx={{ overflowWrap: "anywhere", lineHeight: 1.45 }}
        >
          {detail}
        </Typography>
        {children}
      </Box>
      {action && <Box sx={{ flexShrink: 0, display: "flex" }}>{action}</Box>}
    </Box>
  );
}
