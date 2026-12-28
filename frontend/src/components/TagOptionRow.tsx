import Box from "@mui/material/Box";
import { isHexColor } from "@/lib/color";
import PickerOptionRow, { type PickerOptionRowProps } from "./PickerOptionRow";

/** A tag in the list of a picker: its colour, its name and how many documents have it. */
export default function TagOptionRow({ optionProps, option }: Omit<PickerOptionRowProps, "marker">) {
  return (
    <PickerOptionRow
      optionProps={optionProps}
      option={option}
      marker={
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
      }
    />
  );
}
