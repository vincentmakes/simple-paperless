import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import MaterialSymbol from "@/components/MaterialSymbol";
import { iconSize, radius } from "@/theme";
import FieldError from "./FieldError";
import type { QuickEdit } from "./useQuickEdit";

const LINE_HEIGHT = 1.35;

const clamped = {
  display: "-webkit-box",
  overflow: "hidden",
  overflowWrap: "anywhere",
  WebkitBoxOrient: "vertical",
  WebkitLineClamp: 2,
  lineHeight: LINE_HEIGHT,
} as const;

/** The title. A click, Enter or F2 turns it into a field, for those who may change it. */
export default function PreviewTitle({ edit, editable }: { edit: QuickEdit; editable: boolean }) {
  const { t } = useTranslation("documents");
  const { title } = edit.document;
  const [draft, setDraft] = useState<string | null>(null);
  /** What the field began with. The title may change on the server while it is open. */
  const [began, setBegan] = useState(title);
  const startEditing = () => {
    setBegan(title);
    setDraft(title);
  };
  const button = useRef<HTMLButtonElement>(null);
  // Leaving by a key goes back to the title. Whoever clicked elsewhere is there already.
  const byKey = useRef(false);
  useEffect(() => {
    if (draft === null && byKey.current) button.current?.focus();
    byKey.current = false;
  }, [draft]);

  if (!editable) {
    return (
      <Typography variant="subtitle1" component="h2" title={title} sx={{ ...clamped, py: 0.75 }}>
        {title}
      </Typography>
    );
  }
  if (draft === null) {
    return (
      <>
        <Typography variant="subtitle1" component="h2" sx={{ display: "flex", ml: -0.75 }}>
          {/* Not on focus: that comes back here after each save, and it would cover the tags. */}
          <Tooltip title={t("preview.editTitle")} describeChild disableFocusListener>
            <ButtonBase
              ref={button}
              disableRipple
              onClick={startEditing}
              onKeyDown={(event) => {
                if (event.key === "F2") startEditing();
              }}
              sx={{
                font: "inherit",
                letterSpacing: "inherit",
                textAlign: "start",
                minWidth: 0,
                gap: 0.75,
                px: 0.75,
                py: 0.75,
                borderRadius: `${radius.control}px`,
                "&:hover": { bgcolor: "action.hover" },
                "&:hover svg, &.Mui-focusVisible svg": { color: "text.primary" },
                "&.Mui-focusVisible": { outlineOffset: -2 },
              }}
            >
              <Box component="span" sx={{ ...clamped, minWidth: 0 }}>
                {title}
              </Box>
              <MaterialSymbol icon="edit" size={iconSize.xs} color="text.secondary" />
            </ButtonBase>
          </Tooltip>
        </Typography>
        <FieldError>{edit.errors.title}</FieldError>
      </>
    );
  }

  const save = () => {
    const accepted = draft === began || edit.set("title", draft);
    if (accepted) setDraft(null);
    return accepted;
  };
  return (
    <>
      <TextField
        autoFocus
        fullWidth
        size="small"
        // A long title wraps, as it does when it is shown. Enter still saves.
        multiline
        maxRows={4}
        value={draft}
        error={Boolean(edit.errors.title)}
        onChange={(event) => setDraft(event.target.value.replace(/\s*\n\s*/g, " "))}
        onFocus={(event) => event.target.select()}
        onBlur={() => {
          // Escape takes the field away, and that is a blur in some browsers.
          if (!byKey.current) save();
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Enter") {
            event.preventDefault();
            byKey.current = save();
          } else if (event.key === "Escape") {
            // One key press closes one thing: the offer to undo the last change stays.
            event.preventDefault();
            byKey.current = true;
            edit.clearError("title");
            setDraft(null);
          }
        }}
        slotProps={{
          htmlInput: { "aria-label": t("columns.title") },
          input: {
            sx: ({ typography }) => ({
              ...typography.subtitle1,
              lineHeight: LINE_HEIGHT,
              ml: -0.75,
              px: 0.75,
              py: 0.75,
            }),
          },
        }}
      />
      <FieldError>{edit.errors.title}</FieldError>
    </>
  );
}
