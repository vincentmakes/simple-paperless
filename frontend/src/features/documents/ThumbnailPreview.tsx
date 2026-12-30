import Box from "@mui/material/Box";
import Fade from "@mui/material/Fade";
import Paper from "@mui/material/Paper";
import Popper from "@mui/material/Popper";
import Skeleton from "@mui/material/Skeleton";
import { useMemo, useState } from "react";
import { documentFileUrl, type FileOwner } from "@/lib/documentFileUrl";

const WIDTH = 220;
const HEIGHT = Math.round(WIDTH * Math.SQRT2);

export interface ThumbnailPlace {
  /** What it stands beside: the pointer, or a row. */
  rect: DOMRect;
  /** Below `rect`, or above it where there is no room; not to its right. */
  below: boolean;
}

/** The first page of a document, next to what is pointed at. */
export default function ThumbnailPreview({ document, place: { rect, below } }: { document: FileOwner; place: ThumbnailPlace }) {
  const [loaded, setLoaded] = useState(false);
  const anchor = useMemo(() => ({ getBoundingClientRect: () => rect }), [rect]);
  return (
    <Popper
      open
      transition
      // A picture for the eye only; the grid has the same in words.
      role="presentation"
      anchorEl={anchor}
      placement={below ? "bottom-start" : "right-start"}
      // Never under the pointer: it would flicker and block the rows.
      modifiers={[{ name: "offset", options: { offset: below ? [0, 6] : [-24, 24] } }]}
      sx={{ pointerEvents: "none", zIndex: "tooltip" }}
    >
      {({ TransitionProps }) => (
        <Fade {...TransitionProps}>
          <Paper
            elevation={8}
            data-testid="thumbnail-preview"
            sx={{ p: 0.75, border: 1, borderColor: "divider" }}
          >
            <Box sx={{ position: "relative", width: WIDTH, height: HEIGHT, borderRadius: 1, overflow: "hidden" }}>
              {!loaded && <Skeleton variant="rectangular" width="100%" height="100%" />}
              <Box
                component="img"
                src={documentFileUrl(document, "thumb")}
                alt=""
                onLoad={() => setLoaded(true)}
                sx={{
                  position: "absolute",
                  inset: 0,
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                  objectPosition: "top",
                  opacity: loaded ? 1 : 0,
                }}
              />
            </Box>
          </Paper>
        </Fade>
      )}
    </Popper>
  );
}
