import IconButton from "@mui/material/IconButton";
import InputAdornment from "@mui/material/InputAdornment";
import TextField from "@mui/material/TextField";
import type { SxProps, Theme } from "@mui/material/styles";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import MaterialSymbol from "@/components/MaterialSymbol";
import { useIsPhone } from "@/hooks/useViewport";
import { iconSize, layout, radius } from "@/theme";

const DEBOUNCE_MS = 350;
const TYPING = "input, textarea, select, [contenteditable=true]";

export interface SearchFieldProps {
  value: string;
  onChange: (value: string) => void;
  /** Mention the `/` key in the empty field. */
  shortcutHint?: boolean;
  sx?: SxProps<Theme>;
}

/** Full-text search, answered by the server once the typing pauses. `/` focuses it. */
export default function SearchField({ value, onChange, shortcutHint = false, sx }: SearchFieldProps) {
  const { t } = useTranslation("documents");
  const isPhone = useIsPhone();
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(value);
  const timer = useRef<number | undefined>(undefined);
  /** What this field last said; any other value comes from outside. */
  const said = useRef(value);

  useEffect(() => {
    if (value === said.current) return;
    said.current = value;
    window.clearTimeout(timer.current);
    setText(value);
  }, [value]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.defaultPrevented) return;
      if (event.target instanceof Element && event.target.closest(`${TYPING}, [role=dialog]`)) return;
      // Under an open document the list is out of reach.
      if (input.current?.closest("[inert]")) return;
      event.preventDefault();
      input.current?.focus();
      input.current?.select();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // The filters can change between the last letter and the pause after it.
  const latest = useRef(onChange);
  useEffect(() => {
    latest.current = onChange;
  });
  const say = (next: string) => {
    window.clearTimeout(timer.current);
    const query = next.trim();
    if (query === said.current) return;
    said.current = query;
    latest.current(query);
  };
  const type = (next: string) => {
    setText(next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => say(next), DEBOUNCE_MS);
  };
  const clear = () => {
    setText("");
    say("");
    input.current?.focus();
  };

  return (
    <TextField
      inputRef={input}
      size="small"
      value={text}
      placeholder={t("search.placeholder")}
      onChange={(event) => type(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          say(text);
          // Put the keyboard away so the results can be seen.
          if (isPhone) input.current?.blur();
        } else if (event.key === "Escape" && text) {
          event.preventDefault();
          clear();
        }
      }}
      slotProps={{
        htmlInput: {
          "aria-label": t("search.label"),
          "aria-keyshortcuts": "/",
          enterKeyHint: "search",
          autoCapitalize: "none",
          maxLength: 500,
        },
        input: {
          startAdornment: (
            <InputAdornment position="start">
              <MaterialSymbol icon="search" size={iconSize.md} />
            </InputAdornment>
          ),
          endAdornment: text ? (
            <InputAdornment position="end">
              <IconButton size="small" edge="end" aria-label={t("search.clear")} onClick={clear}>
                <MaterialSymbol icon="close" size={iconSize.sm} />
              </IconButton>
            </InputAdornment>
          ) : (
            shortcutHint && (
              <InputAdornment position="end">
                <kbd aria-hidden>/</kbd>
              </InputAdornment>
            )
          ),
        },
      }}
      sx={[
        {
          "& .MuiOutlinedInput-root": {
            bgcolor: "background.paper",
            // iOS zooms into fields with smaller text.
            fontSize: { xs: 16, sm: 14 },
            height: { xs: layout.touchTarget, sm: 38 },
          },
          "& kbd": {
            font: "inherit",
            fontSize: 12,
            lineHeight: "18px",
            minWidth: 18,
            textAlign: "center",
            color: "text.secondary",
            border: 1,
            borderColor: "divider",
            borderRadius: `${radius.chip - 2}px`,
          },
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    />
  );
}
