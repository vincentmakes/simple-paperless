import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { useEffect, useRef, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import MaterialSymbol from "@/components/MaterialSymbol";
import { iconSize, radius } from "@/theme";

/**
 * In place of "Analyse again" while the document has the tag. When the AI tool takes the tag off is
 * its own affair: nobody asks for that here, so this stays until the document is read again.
 * `asked` is set when the button is pressed: its focus comes here then, and not to another control,
 * where one more press of Enter would do something.
 */
export default function WaitingForAnalysis({ asked }: { asked: RefObject<boolean> }) {
  const { t } = useTranslation("detail");
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    // Nobody is moved who has gone somewhere else meanwhile.
    if (asked.current && document.activeElement === document.body) {
      ref.current?.focus({ preventScroll: true });
    }
    asked.current = false;
  }, [asked]);
  return (
    <Box
      ref={ref}
      tabIndex={-1}
      sx={{
        display: "flex",
        alignItems: "center",
        gap: 0.75,
        color: "text.secondary",
        whiteSpace: "nowrap",
        borderRadius: `${radius.control}px`,
      }}
    >
      <MaterialSymbol icon="hourglass_empty" size={iconSize.sm} />
      <Typography variant="body2" component="span">
        {t("actions.waiting")}
      </Typography>
    </Box>
  );
}
