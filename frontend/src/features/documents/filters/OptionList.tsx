import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import OptionRow from "./OptionRow";
import OptionSearch from "./OptionSearch";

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
export const SHORT = 8;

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
        <OptionSearch label={searchLabel} value={search} onChange={setSearch} />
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
