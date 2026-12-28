import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Chip, { type ChipProps } from "@mui/material/Chip";
import { useTheme } from "@mui/material/styles";
import { inkOn, isHexColor } from "@/lib/color";
import { iconSize, radius, STATUS_COLORS } from "@/theme";
import type { Tag } from "@/types";
import MaterialSymbol from "./MaterialSymbol";

export interface TagChipProps extends Omit<ChipProps, "label" | "color" | "variant" | "children"> {
  tag: Pick<Tag, "name" | "color">;
  /** Puts a button into the chip. Without it, a chip with `onDelete` is a button as a whole. */
  remove?: { label: string; onClick: () => void };
}

/** A tag in its own colour. Long names are cut; the full one is the tooltip. */
export default function TagChip({ tag, size = "small", remove, sx, ...rest }: TagChipProps) {
  const { palette } = useTheme();
  const fill = isHexColor(tag.color) ? tag.color : STATUS_COLORS[palette.mode].neutral;
  const text = inkOn(fill);
  return (
    <Chip
      {...rest}
      size={size}
      label={remove ? <Removable name={tag.name} {...remove} /> : tag.name}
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
          ...(remove && { "& .MuiChip-label": { display: "flex", height: "100%", pr: 0 } }),
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    />
  );
}

function Removable({ name, label, onClick }: { name: string; label: string; onClick: () => void }) {
  return (
    <>
      <Box component="span" sx={{ alignSelf: "center", overflow: "hidden", textOverflow: "ellipsis" }}>
        {name}
      </Box>
      <ButtonBase
        aria-label={label}
        title={label}
        onClick={onClick}
        disableRipple
        sx={{
          flexShrink: 0,
          width: 24,
          opacity: 0.75,
          borderRadius: `${radius.chip}px`,
          "&:hover, &.Mui-focusVisible": { opacity: 1 },
          // The label around it clips, and the primary colour may be that of the tag.
          "&.Mui-focusVisible": { outline: "2px solid currentColor", outlineOffset: -4 },
        }}
      >
        <MaterialSymbol icon="close" size={iconSize.xs} />
      </ButtonBase>
    </>
  );
}
