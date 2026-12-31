import Chip from "@mui/material/Chip";
import { layout } from "@/theme";

export interface ChoiceChipProps {
  label: string;
  active: boolean;
  onClick: () => void;
}

/** One of a few ready-made choices of a filter. Whoever uses it lets a tap on the active one clear it. */
export default function ChoiceChip({ label, active, onClick }: ChoiceChipProps) {
  return (
    <Chip
      label={label}
      size="small"
      variant={active ? "filled" : "outlined"}
      color={active ? "primary" : "default"}
      aria-pressed={active}
      onClick={onClick}
      sx={{ height: { xs: layout.touchTarget, sm: 26 }, fontSize: { xs: 14, sm: 12.5 }, px: { xs: 0.5, sm: 0 } }}
    />
  );
}
