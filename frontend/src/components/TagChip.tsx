import Chip, { type ChipProps } from "@mui/material/Chip";
import { useTheme } from "@mui/material/styles";
import { inkOn, isHexColor } from "@/lib/color";
import { iconSize, STATUS_COLORS } from "@/theme";
import type { Tag } from "@/types";
import MaterialSymbol from "./MaterialSymbol";

export interface TagChipProps extends Omit<ChipProps, "label" | "color" | "variant" | "children"> {
  tag: Pick<Tag, "name" | "color">;
}

/** A tag in its own colour. Long names are cut; the full one is the tooltip. */
export default function TagChip({ tag, size = "small", sx, ...rest }: TagChipProps) {
  const { palette } = useTheme();
  const fill = isHexColor(tag.color) ? tag.color : STATUS_COLORS[palette.mode].neutral;
  const text = inkOn(fill);
  return (
    <Chip
      {...rest}
      size={size}
      label={tag.name}
      title={tag.name}
      deleteIcon={<MaterialSymbol icon="close" size={iconSize.xs} />}
      sx={[
        {
          maxWidth: 200,
          fontWeight: 500,
          bgcolor: fill,
          color: text,
          "&&:hover, &&.Mui-focusVisible": { bgcolor: fill },
          "& .MuiChip-deleteIcon, & .MuiChip-deleteIcon:hover": { color: text },
          "& .MuiChip-deleteIcon": { opacity: 0.75, borderRadius: 1 },
          "& .MuiChip-deleteIcon:hover": { opacity: 1 },
          "&.Mui-disabled": { opacity: 0.6 },
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    />
  );
}
