import Box from "@mui/material/Box";
import Drawer from "@mui/material/Drawer";
import IconButton from "@mui/material/IconButton";
import Typography from "@mui/material/Typography";
import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import MaterialSymbol from "@/components/MaterialSymbol";
import NotifyHost from "@/hooks/NotifyHost";
import { iconSize, radius } from "@/theme";

export interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  /** Next to the close button. */
  headerAction?: ReactNode;
  /** Stays in place under the scrolling content. */
  footer?: ReactNode;
  /** As high as it gets, for content that comes in different heights. */
  tall?: boolean;
  children: ReactNode;
}

/** A panel that slides up from the bottom edge of a phone. */
export default function BottomSheet({ open, onClose, title, headerAction, footer, tall, children }: BottomSheetProps) {
  const { t } = useTranslation();
  const titleId = useId();
  return (
    <Drawer
      anchor="bottom"
      open={open}
      onClose={onClose}
      slotProps={{
        paper: {
          role: "dialog",
          "aria-labelledby": titleId,
          sx: {
            maxHeight: "88dvh",
            height: tall ? "88dvh" : undefined,
            borderTopLeftRadius: radius.surface + 4,
            borderTopRightRadius: radius.surface + 4,
          },
        },
      }}
    >
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 0.5,
          flexShrink: 0,
          minHeight: 56,
          pl: 2,
          pr: 1,
          borderBottom: 1,
          borderColor: "divider",
        }}
      >
        <Typography id={titleId} variant="h6" component="h2" sx={{ flex: 1 }}>
          {title}
        </Typography>
        {headerAction}
        <IconButton onClick={onClose} aria-label={t("actions.close")}>
          <MaterialSymbol icon="close" size={iconSize.md} />
        </IconButton>
      </Box>
      <Box
        sx={{ flex: 1, minHeight: 0, overflowY: "auto", pb: footer ? 0 : "env(safe-area-inset-bottom)" }}
      >
        {children}
      </Box>
      {footer && (
        <Box
          sx={{
            flexShrink: 0,
            px: 2,
            pt: 1.5,
            pb: "calc(12px + env(safe-area-inset-bottom))",
            borderTop: 1,
            borderColor: "divider",
          }}
        >
          {footer}
        </Box>
      )}
      <NotifyHost open={open} />
    </Drawer>
  );
}
