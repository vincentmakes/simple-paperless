import IconButton from "@mui/material/IconButton";
import InputAdornment from "@mui/material/InputAdornment";
import TextField, { type TextFieldProps } from "@mui/material/TextField";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import MaterialSymbol from "@/components/MaterialSymbol";
import { iconSize } from "@/theme";

type SecretFieldProps = Omit<TextFieldProps, "type" | "slotProps" | "label"> & { label: string };

/** A password-like field with a button to show what was typed. */
export default function SecretField({ label, ...props }: SecretFieldProps) {
  const { t } = useTranslation("auth");
  const [visible, setVisible] = useState(false);
  return (
    <TextField
      {...props}
      label={label}
      type={visible ? "text" : "password"}
      slotProps={{
        htmlInput: { autoCapitalize: "none", autoCorrect: "off", spellCheck: false },
        input: {
          endAdornment: (
            <InputAdornment position="end">
              <IconButton
                edge="end"
                onClick={() => setVisible((v) => !v)}
                aria-label={visible ? t("hide", { field: label }) : t("show", { field: label })}
              >
                <MaterialSymbol
                  icon={visible ? "visibility_off" : "visibility"}
                  size={iconSize.md}
                />
              </IconButton>
            </InputAdornment>
          ),
        },
      }}
    />
  );
}
