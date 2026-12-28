import Box from "@mui/material/Box";
import { isHexColor } from "@/lib/color";
import { iconSize } from "@/theme";
import MaterialSymbol from "./MaterialSymbol";
import PickerOptionRow, { type PickerOptionRowProps } from "./PickerOptionRow";

/** A tag in the list of a picker: its colour, its name and how many documents have it. */
export default function TagOptionRow({ option, ...rest }: Omit<PickerOptionRowProps, "marker">) {
  return (
    <PickerOptionRow
      {...rest}
      option={option}
      marker={
        option.kind === "none" ? (
          <MaterialSymbol icon="remove" size={iconSize.sm} color="text.secondary" sx={{ mx: -0.375 }} />
        ) : (
          <Box
            sx={{
              width: 12,
              height: 12,
              borderRadius: "50%",
              flexShrink: 0,
              border: 1,
              borderColor: "divider",
              bgcolor:
                option.kind === "item" && isHexColor(option.color) ? option.color : "text.disabled",
            }}
          />
        )
      }
    />
  );
}
