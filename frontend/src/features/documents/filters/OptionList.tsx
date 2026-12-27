import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import IconButton from "@mui/material/IconButton";
import InputAdornment from "@mui/material/InputAdornment";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import CheckboxIcon from "@/components/grid/CheckboxIcon";
import MaterialSymbol from "@/components/MaterialSymbol";
import { useIsPhone } from "@/hooks/useViewport";
import { iconSize, layout } from "@/theme";
import ColorDot from "../ColorDot";

export interface FilterOption {
  id: number;
  name: string;
  count: number;
  color?: string;
}

export interface OptionListProps {
  options: readonly FilterOption[];
  selected: readonly number[];
  onChange: (ids: number[]) => void;
  searchLabel: string;
  /** A first row for documents without a value. */
  notSet?: { label: string; checked: boolean; onChange: (checked: boolean) => void };
}

/** A list longer than this is cut short and gets a search box. */
const SHORT = 8;

/** Checkboxes with the document count of each entry. */
export default function OptionList({ options, selected, onChange, searchLabel, notSet }: OptionListProps) {
  const { t } = useTranslation("documents");
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState(false);
  const long = options.length > SHORT + 1;
  const wanted = search.trim().toLocaleLowerCase();
  const matches = wanted
    ? options.filter((option) => option.name.toLocaleLowerCase().includes(wanted))
    : options;
  const cut = long && !expanded && !wanted;
  // What is ticked stays in sight.
  const shown = cut ? matches.filter((o, i) => i < SHORT || selected.includes(o.id)) : matches;
  const toggle = (id: number, on: boolean) =>
    onChange(on ? [...selected, id] : selected.filter((other) => other !== id));

  return (
    <>
      {long && (
        <TextField
          size="small"
          fullWidth
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={searchLabel}
          slotProps={{
            htmlInput: { "aria-label": searchLabel },
            input: {
              sx: { fontSize: { xs: 16, sm: 13.5 } },
              startAdornment: (
                <InputAdornment position="start">
                  <MaterialSymbol icon="search" size={iconSize.sm} />
                </InputAdornment>
              ),
              endAdornment: search && (
                <InputAdornment position="end">
                  <IconButton
                    size="small"
                    edge="end"
                    aria-label={t("search.clear")}
                    onClick={() => setSearch("")}
                  >
                    <MaterialSymbol icon="close" size={iconSize.xs} />
                  </IconButton>
                </InputAdornment>
              ),
            },
          }}
          sx={{ mb: 0.75 }}
        />
      )}
      {notSet && !wanted && (
        <OptionRow label={notSet.label} checked={notSet.checked} onChange={notSet.onChange} muted />
      )}
      {shown.map((option) => (
        <OptionRow
          key={option.id}
          label={option.name}
          count={option.count}
          color={option.color}
          checked={selected.includes(option.id)}
          onChange={(on) => toggle(option.id, on)}
        />
      ))}
      {matches.length === 0 && (
        <Typography variant="body2" color="text.secondary" sx={{ py: 1 }}>
          {t("filters.noMatches")}
        </Typography>
      )}
      {long && !wanted && (
        <Button size="small" onClick={() => setExpanded(!expanded)} sx={{ mt: 0.5, ml: -0.5 }}>
          {expanded ? t("filters.showFewer") : t("filters.showAll", { count: options.length })}
        </Button>
      )}
    </>
  );
}

interface OptionRowProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  count?: number;
  color?: string;
  muted?: boolean;
}

function OptionRow({ label, checked, onChange, count, color, muted = false }: OptionRowProps) {
  const { t } = useTranslation();
  const boxSize = useIsPhone() ? 20 : 16;
  return (
    <Box
      component="label"
      sx={{
        display: "flex",
        alignItems: "center",
        gap: 1,
        mx: -1,
        px: 1,
        minHeight: { xs: layout.touchTarget, sm: 32 },
        borderRadius: 1,
        cursor: "pointer",
        "&:hover": { bgcolor: "action.hover" },
      }}
    >
      <Checkbox
        size="small"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        slotProps={{
          input: {
            "aria-label":
              count === undefined
                ? label
                : `${label}, ${t("picker.documentCount", { count })}`,
          },
        }}
        icon={<CheckboxIcon size={boxSize} />}
        checkedIcon={<CheckboxIcon size={boxSize} icon="check" />}
        sx={{ p: 0.25, ml: -0.25 }}
      />
      {color !== undefined && <ColorDot color={color} />}
      <Typography
        component="span"
        noWrap
        title={label}
        sx={{
          flex: 1,
          minWidth: 0,
          fontSize: { xs: 15, sm: 13.5 },
          fontWeight: checked ? 600 : 400,
          ...(muted && { fontStyle: "italic", color: "text.secondary" }),
        }}
      >
        {label}
      </Typography>
      {count !== undefined && (
        <Typography
          component="span"
          sx={{ fontSize: 12, color: "text.secondary", fontVariantNumeric: "tabular-nums" }}
        >
          {count}
        </Typography>
      )}
    </Box>
  );
}
