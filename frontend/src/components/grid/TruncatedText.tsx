import Box from "@mui/material/Box";
import type { SxProps, Theme } from "@mui/material/styles";

/**
 * One line of cell text. Hovering shows all of it, but only while the column
 * is too narrow: measured at that moment, so it follows a resize.
 */
export default function TruncatedText({ text, sx }: { text: string; sx?: SxProps<Theme> }) {
  return (
    <Box
      component="span"
      onMouseEnter={({ currentTarget: el }) => {
        if (el.scrollWidth > el.clientWidth) el.title = text;
        else el.removeAttribute("title");
      }}
      sx={[
        { display: "block", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      {text}
    </Box>
  );
}
