import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { visuallyHidden } from "@mui/utils";
import type { ReactNode } from "react";
import { useIsPhone } from "@/hooks/useViewport";

export interface PageHeaderProps {
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
  /**
   * Phones show the page's name in the top bar, so the heading is left to
   * screen readers there. Set this when the title says more than that.
   */
  showTitleOnPhone?: boolean;
}

/** A page's heading with its actions; wraps on narrow screens. */
export default function PageHeader({
  title,
  subtitle,
  actions,
  showTitleOnPhone = false,
}: PageHeaderProps) {
  const hidden = useIsPhone() && !showTitleOnPhone;
  const empty = hidden && !subtitle && !actions;
  return (
    <Box
      sx={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: empty ? 0 : 1.5,
        mb: empty ? 0 : 2,
      }}
    >
      <Box sx={{ flex: "1 1 auto", minWidth: 0 }}>
        <Typography variant="h5" component="h1" sx={hidden ? visuallyHidden : undefined}>
          {title}
        </Typography>
        {subtitle && (
          <Typography variant="body2" color="text.secondary" component="div" sx={{ mt: 0.25 }}>
            {subtitle}
          </Typography>
        )}
      </Box>
      {actions && <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>{actions}</Box>}
    </Box>
  );
}
