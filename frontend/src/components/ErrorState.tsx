import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { apiErrorMessage } from "@/lib/apiErrorMessage";
import { iconSize } from "@/theme";
import EmptyState from "./EmptyState";
import MaterialSymbol from "./MaterialSymbol";

export interface ErrorStateProps {
  /** The failure; put into words by its code. */
  error?: unknown;
  /** A sentence to show instead of the one derived from `error`. */
  message?: string;
  title?: string;
  onRetry?: () => void;
  /** Another way out, next to Retry. */
  action?: ReactNode;
}

export default function ErrorState({ error, message, title, onRetry, action }: ErrorStateProps) {
  const { t } = useTranslation();
  return (
    <Box role="alert" sx={{ flex: 1, display: "flex", flexDirection: "column", height: "100%" }}>
      <EmptyState
        icon="error"
        tone="error"
        title={title ?? t("states.errorTitle")}
        hint={message ?? apiErrorMessage(error, t)}
        action={
          (onRetry || action) && (
            <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap", justifyContent: "center" }}>
              {onRetry && (
                <Button
                  variant="outlined"
                  onClick={onRetry}
                  startIcon={<MaterialSymbol icon="refresh" size={iconSize.sm} />}
                >
                  {t("actions.retry")}
                </Button>
              )}
              {action}
            </Box>
          )
        }
      />
    </Box>
  );
}
