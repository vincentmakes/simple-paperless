import IconButton from "@mui/material/IconButton";
import InputAdornment from "@mui/material/InputAdornment";
import TextField from "@mui/material/TextField";
import { useTranslation } from "react-i18next";
import MaterialSymbol from "@/components/MaterialSymbol";
import { iconSize } from "@/theme";

interface Props {
  label: string;
  value: string;
  onChange: (value: string) => void;
}

/** Narrows the options of one filter section. */
export default function OptionSearch({ label, value, onChange }: Props) {
  const { t } = useTranslation("documents");
  return (
    <TextField
      size="small"
      fullWidth
      value={value}
      onChange={(event) => onChange(event.target.value)}
      placeholder={label}
      slotProps={{
        htmlInput: { "aria-label": label },
        input: {
          sx: { fontSize: { xs: 16, sm: 13.5 } },
          startAdornment: (
            <InputAdornment position="start">
              <MaterialSymbol icon="search" size={iconSize.sm} />
            </InputAdornment>
          ),
          endAdornment: value && (
            <InputAdornment position="end">
              <IconButton
                size="small"
                edge="end"
                aria-label={t("search.clear")}
                onClick={() => onChange("")}
              >
                <MaterialSymbol icon="close" size={iconSize.xs} />
              </IconButton>
            </InputAdornment>
          ),
        },
      }}
      sx={{ mb: 0.75 }}
    />
  );
}
