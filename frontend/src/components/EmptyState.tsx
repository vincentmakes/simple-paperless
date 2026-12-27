import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { alpha } from "@mui/material/styles";
import type { ReactNode } from "react";
import { iconSize } from "@/theme";
import MaterialSymbol, { type IconName } from "./MaterialSymbol";

export interface EmptyStateProps {
  icon: IconName;
  title: string;
  hint?: ReactNode;
  action?: ReactNode;
  tone?: "neutral" | "error";
}

/** Centred icon, title and hint for a surface without content. */
export default function EmptyState({ icon, title, hint, action, tone = "neutral" }: EmptyStateProps) {
  const color = tone === "error" ? "error" : "primary";
  return (
    <Box
      sx={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        textAlign: "center",
        minHeight: 280,
        // Fills a flex column (PageBody) as well as a box of fixed height.
        flex: 1,
        height: "100%",
        px: 3,
        py: 5,
      }}
    >
      <Box
        sx={{
          display: "grid",
          placeItems: "center",
          width: 80,
          height: 80,
          mb: 2.5,
          borderRadius: "50%",
          bgcolor: (theme) => alpha(theme.palette[color].main, 0.12),
        }}
      >
        <MaterialSymbol icon={icon} size={iconSize.hero} color={`${color}.main`} />
      </Box>
      <Typography variant="h6" component="p">
        {title}
      </Typography>
      {hint && (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.75, maxWidth: 380 }}>
          {hint}
        </Typography>
      )}
      {action && <Box sx={{ mt: 3 }}>{action}</Box>}
    </Box>
  );
}
