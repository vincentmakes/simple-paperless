import Box from "@mui/material/Box";
import type { ReactNode } from "react";

export interface PageBodyProps {
  children: ReactNode;
  /** Centre the content at this width, for pages that are read. */
  maxWidth?: number;
}

/** A page that scrolls as a whole, with the standard page padding. */
export default function PageBody({ children, maxWidth }: PageBodyProps) {
  return (
    <Box sx={{ height: "100%", overflow: "auto", px: { xs: 2, sm: 3 }, py: { xs: 2, sm: 3 } }}>
      <Box
        sx={{
          maxWidth,
          mx: "auto",
          minHeight: "100%",
          display: "flex",
          flexDirection: "column",
        }}
      >
        {children}
      </Box>
    </Box>
  );
}
