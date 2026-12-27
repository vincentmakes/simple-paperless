import Box from "@mui/material/Box";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { radius, typography } from "@/theme";

interface Props {
  value: string;
  onChange: (value: string) => void;
  /** Why the template was refused; from the server it is in the server's language. */
  error?: string;
  disabled?: boolean;
}

/** The common ones of the names Paperless-ngx fills in. */
const PLACEHOLDERS = [
  "title",
  "correspondent",
  "document_type",
  "tag_list",
  "created_year",
  "created_month",
  "created_day",
  "added_year",
  "asn",
  "owner_username",
  "original_name",
].map((name) => `{{ ${name} }}`);

const EXAMPLE = "{{ created_year }}/{{ correspondent }}/{{ title }}";

/** The template Paperless-ngx makes a file's place on its disk from. */
export default function PathTemplateField({ value, onChange, error, disabled }: Props) {
  const { t } = useTranslation("manage");
  const id = useId();
  return (
    <Box>
      <TextField
        fullWidth
        multiline
        minRows={2}
        maxRows={8}
        label={t("form.path")}
        value={value}
        placeholder={EXAMPLE}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        error={Boolean(error)}
        helperText={error ?? t("form.pathHint")}
        slotProps={{
          htmlInput: { spellCheck: false, autoCapitalize: "off", autoComplete: "off" },
          input: { sx: { fontFamily: typography.fontFamilyMono, fontSize: { sm: 14 } } },
        }}
      />
      <Typography id={id} variant="caption" component="p" color="text.secondary" sx={{ mt: 2, mb: 0.75 }}>
        {t("form.placeholders")}
      </Typography>
      <Box
        component="ul"
        aria-labelledby={id}
        sx={{ display: "flex", flexWrap: "wrap", gap: 0.75, m: 0, p: 0, listStyle: "none" }}
      >
        {PLACEHOLDERS.map((placeholder) => (
          <Box
            component="li"
            key={placeholder}
            sx={{
              px: 0.75,
              py: 0.25,
              fontFamily: typography.fontFamilyMono,
              fontSize: 12,
              bgcolor: "action.hover",
              borderRadius: `${radius.chip}px`,
              whiteSpace: "nowrap",
            }}
          >
            {placeholder}
          </Box>
        ))}
      </Box>
    </Box>
  );
}
