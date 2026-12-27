import Box from "@mui/material/Box";
import Switch from "@mui/material/Switch";
import Typography from "@mui/material/Typography";
import { layout, shadow } from "@/theme";

export interface SwitchRowProps {
  label: string;
  count?: number;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

export default function SwitchRow({ label, count, checked, onChange }: SwitchRowProps) {
  return (
    <Box
      component="label"
      sx={{
        display: "flex",
        alignItems: "center",
        gap: 1,
        minHeight: { xs: layout.touchTarget, sm: 34 },
        cursor: "pointer",
      }}
    >
      <Typography component="span" sx={{ flex: 1, fontSize: { xs: 15, sm: 13.5 } }}>
        {label}
      </Typography>
      {count !== undefined && (
        <Typography
          component="span"
          aria-hidden
          sx={{ fontSize: 12, color: "text.secondary", fontVariantNumeric: "tabular-nums" }}
        >
          {count}
        </Typography>
      )}
      <Switch
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        slotProps={{ input: { "aria-label": label, role: "switch" } }}
        sx={(theme) => ({
          width: 34,
          height: 20,
          p: 0,
          flexShrink: 0,
          overflow: "visible",
          "& .MuiSwitch-switchBase": {
            p: "3px",
            "&.Mui-checked": { transform: "translateX(14px)", color: theme.palette.background.paper },
            "&.Mui-checked + .MuiSwitch-track": { opacity: 1 },
            "&.Mui-focusVisible + .MuiSwitch-track": {
              outline: `2px solid ${theme.palette.primary.main}`,
              outlineOffset: 2,
            },
          },
          "& .MuiSwitch-thumb": {
            width: 14,
            height: 14,
            boxShadow: shadow.low,
            color: theme.palette.background.paper,
          },
          "& .MuiSwitch-track": {
            borderRadius: 10,
            opacity: 1,
            bgcolor: theme.palette.text.secondary,
          },
          "& .MuiSwitch-switchBase:not(.Mui-checked) + .MuiSwitch-track": { opacity: 0.55 },
        })}
      />
    </Box>
  );
}
