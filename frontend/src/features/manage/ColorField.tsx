import Box from "@mui/material/Box";
import InputAdornment from "@mui/material/InputAdornment";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { visuallyHidden } from "@mui/utils";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import MaterialSymbol from "@/components/MaterialSymbol";
import { inkOn } from "@/lib/color";
import { iconSize, radius, TAG_SWATCHES } from "@/theme";
import { normalizeColor } from "./tagColor";

interface Props {
  /** As typed: it may not be a colour yet. */
  value: string;
  onChange: (value: string) => void;
  error?: string;
  disabled?: boolean;
}

/** A palette to pick from, and a field for any other colour. */
export default function ColorField({ value, onChange, error, disabled }: Props) {
  const { t } = useTranslation("manage");
  const id = useId();
  const color = normalizeColor(value);
  return (
    <Box>
      <Typography id={id} variant="subtitle2" component="p" sx={{ mb: 1 }}>
        {t("form.color")}
      </Typography>
      <Box
        role="radiogroup"
        aria-labelledby={id}
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "repeat(6, minmax(0, 1fr))", sm: "repeat(12, minmax(0, 1fr))" },
          gap: { xs: 0.5, sm: 0.75 },
          mb: 2.5,
        }}
      >
        {TAG_SWATCHES.map((swatch) => {
          const selected = swatch === color;
          return (
            <Box
              key={swatch}
              component="label"
              sx={(theme) => ({
                position: "relative",
                display: "grid",
                placeItems: "center",
                height: { xs: 44, sm: 32 },
                cursor: disabled ? "default" : "pointer",
                // The swatch is smaller than what a finger has to hit.
                "& > span": {
                  display: "grid",
                  placeItems: "center",
                  width: 26,
                  [theme.breakpoints.down("sm")]: { width: 32 },
                  aspectRatio: "1",
                  borderRadius: `${radius.control}px`,
                  transition: theme.transitions.create("transform"),
                },
                "&:hover > span": { transform: disabled ? "none" : "scale(1.1)" },
                "& > input:checked + span": {
                  boxShadow: `0 0 0 2px ${theme.palette.background.paper}, 0 0 0 4px ${theme.palette.text.primary}`,
                },
                "& > input:focus-visible + span": {
                  outline: `2px solid ${theme.palette.primary.main}`,
                  outlineOffset: 5,
                },
              })}
            >
              <input
                type="radio"
                name={id}
                value={swatch}
                checked={selected}
                disabled={disabled}
                onChange={() => onChange(swatch)}
                aria-label={t("form.swatch", { color: swatch })}
                style={visuallyHidden as React.CSSProperties}
              />
              <Box component="span" sx={{ bgcolor: swatch, color: inkOn(swatch) }}>
                {selected && <MaterialSymbol icon="check" size={iconSize.sm} />}
              </Box>
            </Box>
          );
        })}
      </Box>
      <TextField
        fullWidth
        label={t("form.customColor")}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        error={Boolean(error)}
        helperText={error}
        slotProps={{
          htmlInput: { maxLength: 7, spellCheck: false, autoCapitalize: "off", autoComplete: "off" },
          input: {
            startAdornment: (
              <InputAdornment position="start">
                <Box
                  component="input"
                  type="color"
                  aria-label={t("form.pickColor")}
                  value={color ?? TAG_SWATCHES[0]}
                  disabled={disabled}
                  onChange={(event) => onChange(event.target.value)}
                  sx={{
                    width: 28,
                    height: 28,
                    p: 0,
                    border: 1,
                    borderColor: "divider",
                    borderRadius: `${radius.chip}px`,
                    bgcolor: "transparent",
                    cursor: "pointer",
                    "&::-webkit-color-swatch-wrapper": { p: 0 },
                    "&::-webkit-color-swatch": { border: 0, borderRadius: `${radius.chip - 1}px` },
                    "&::-moz-color-swatch": { border: 0, borderRadius: `${radius.chip - 1}px` },
                  }}
                />
              </InputAdornment>
            ),
          },
        }}
      />
    </Box>
  );
}
