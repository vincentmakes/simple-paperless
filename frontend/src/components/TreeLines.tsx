import Box from "@mui/material/Box";
import type { Theme } from "@mui/material/styles";
import { layout } from "@/theme/tokens";
import { treeIndent } from "./grid/treeIndent";

export interface TreeLinesProps {
  /** One entry per level: whether the line of that level goes on below this row. */
  lines: readonly boolean[];
}

/** Longer than any row is high. The row cuts off what is outside it, see `treeRow`. */
const REACH = "100vh";

/** Stronger than the dividers between the rows, among which it would be lost. */
const line = (theme: Theme) => `1px solid ${theme.palette.text.disabled}`;

/**
 * The lines that join the rows of a tree, in the room that `treeIndent` leaves in front of a name.
 * Put it into the first line of the row's text, a box of `position: relative` that begins at that
 * indent: the lines turn into the row at the middle of it, however high the row is. They say
 * nothing to a screen reader, so the row has to name its parent in words.
 */
export default function TreeLines({ lines }: TreeLinesProps) {
  if (lines.length === 0) return null;
  const { max } = layout.treeIndent;
  // Deeper rows are not moved in any further, so the last column is there for all of their levels.
  const columns =
    lines.length > max ? [...lines.slice(0, max - 1), lines.slice(max - 1).some(Boolean)] : lines;
  return (
    <Box
      aria-hidden
      data-testid="tree-lines"
      sx={{
        position: "absolute",
        top: 0,
        bottom: 0,
        right: "100%",
        width: treeIndent(columns.length),
        display: "flex",
        pointerEvents: "none",
      }}
    >
      {columns.map((goesOn, i) => {
        const own = i === columns.length - 1;
        return (
          <Box
            key={i}
            data-line={own ? (goesOn ? "branch" : "last") : goesOn ? "through" : "none"}
            sx={{
              position: "relative",
              flex: 1,
              ...((own || goesOn) && {
                "&::before": {
                  content: '""',
                  position: "absolute",
                  left: "50%",
                  top: `-${REACH}`,
                  bottom: goesOn ? `-${REACH}` : "50%",
                  borderLeft: line,
                },
              }),
              ...(own && {
                "&::after": {
                  content: '""',
                  position: "absolute",
                  left: "50%",
                  // On a phone the column is so narrow that the line has to reach the name to be seen.
                  right: { xs: 0, sm: 2 },
                  bottom: "50%",
                  borderBottom: line,
                },
              }),
            }}
          />
        );
      })}
    </Box>
  );
}
