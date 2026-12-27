import Box from "@mui/material/Box";
import Chip from "@mui/material/Chip";
import TextField from "@mui/material/TextField";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { parseDate } from "@/lib/dates";
import { layout } from "@/theme";
import { QUICK_RANGES, quickRange } from "../dateRanges";

export interface DateRangeFieldsProps {
  /** What the range is about; names the fields for screen readers. */
  label: string;
  from: string | null;
  to: string | null;
  onChange: (from: string | null, to: string | null) => void;
}

/** Quick ranges over a From / To pair. */
export default function DateRangeFields({ label, from, to, onChange }: DateRangeFieldsProps) {
  const { t } = useTranslation("documents");
  const names = {
    thisMonth: t("filters.ranges.thisMonth"),
    last3Months: t("filters.ranges.last3Months"),
    thisYear: t("filters.ranges.thisYear"),
    lastYear: t("filters.ranges.lastYear"),
  };
  return (
    <>
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75, mb: 2 }}>
        {QUICK_RANGES.map((name) => {
          const range = quickRange(name);
          const active = range.from === from && range.to === to;
          return (
            <Chip
              key={name}
              label={names[name]}
              size="small"
              variant={active ? "filled" : "outlined"}
              color={active ? "primary" : "default"}
              aria-pressed={active}
              onClick={() => (active ? onChange(null, null) : onChange(range.from, range.to))}
              sx={{ height: { xs: layout.touchTarget, sm: 26 }, fontSize: { xs: 14, sm: 12.5 }, px: { xs: 0.5, sm: 0 } }}
            />
          );
        })}
      </Box>
      <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 1 }}>
        <DayField label={t("filters.from")} group={label} value={from} onChange={(v) => onChange(v, to)} />
        <DayField label={t("filters.to")} group={label} value={to} onChange={(v) => onChange(from, v)} />
      </Box>
    </>
  );
}

interface DayFieldProps {
  label: string;
  group: string;
  value: string | null;
  onChange: (value: string | null) => void;
}

/** Typing "2026" passes through the years 2, 20 and 202: only a real date is passed on. */
function DayField({ label, group, value, onChange }: DayFieldProps) {
  const [draft, setDraft] = useState(value ?? "");
  useEffect(() => setDraft(value ?? ""), [value]);
  return (
    <TextField
      type="date"
      size="small"
      label={label}
      value={draft}
      onChange={({ target }) => {
        setDraft(target.value);
        if (target.value === "") onChange(null);
        else if (/^[1-9]/.test(target.value) && parseDate(target.value)) onChange(target.value);
      }}
      slotProps={{
        htmlInput: { "aria-label": `${group}: ${label}`, max: "9999-12-31" },
        input: {
          sx: (theme) => ({
            fontSize: 13,
            [theme.breakpoints.down("sm")]: { fontSize: 16, minHeight: layout.touchTarget },
            "& input": { px: 1.25 },
            "& input::-webkit-calendar-picker-indicator": { m: 0, p: 0 },
          }),
        },
      }}
    />
  );
}
