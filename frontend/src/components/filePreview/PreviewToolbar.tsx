import CircularProgress from "@mui/material/CircularProgress";
import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import Paper from "@mui/material/Paper";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { useEffect, useRef, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import MaterialSymbol, { type IconName } from "@/components/MaterialSymbol";
import { useIsPhone } from "@/hooks/useViewport";
import { iconSize, radius } from "@/theme";

/** To the left or to the right, in degrees clockwise. */
export type QuarterTurn = 270 | 90;

export interface FileRotation {
  /** Which way the file is being turned, or `null`. A press does nothing meanwhile. */
  busy: QuarterTurn | null;
  /** Resolves to whether there is a turned file now. */
  onRotate: (degrees: QuarterTurn) => Promise<boolean>;
}

export interface ToolbarRotation extends FileRotation {
  /** The button whose file is on its way, for the toolbar that comes with that. */
  pressed: RefObject<QuarterTurn | null>;
}

export interface PreviewToolbarProps {
  /** Counts from 1. Left out for a file without pages, such as a photo. */
  page?: { current: number; count: number };
  scale: number;
  canZoomIn: boolean;
  canZoomOut: boolean;
  fitted: boolean;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
  rotation?: ToolbarRotation;
}

/** The controls floating over the file. */
export default function PreviewToolbar({
  page,
  scale,
  canZoomIn,
  canZoomOut,
  fitted,
  onZoomIn,
  onZoomOut,
  onFit,
  rotation,
}: PreviewToolbarProps) {
  const { t } = useTranslation("detail");
  // With two buttons more, a phone has no room for everything in words.
  const short = useIsPhone() && rotation !== undefined;
  const button = (icon: IconName, label: string, onClick: () => void, disabled: boolean) => (
    <Tooltip title={label}>
      {/* A disabled button shows no tooltip of its own. */}
      <span>
        <IconButton
          size="small"
          aria-label={label}
          onClick={onClick}
          disabled={disabled}
          sx={{ borderRadius: `${radius.pill}px` }}
        >
          <MaterialSymbol icon={icon} size={iconSize.md} />
        </IconButton>
      </span>
    </Tooltip>
  );
  return (
    <Paper
      role="toolbar"
      aria-label={t("preview.toolbar")}
      elevation={6}
      sx={{
        position: "absolute",
        bottom: 16,
        left: "50%",
        transform: "translateX(-50%)",
        display: "flex",
        alignItems: "center",
        gap: 0.25,
        px: 0.75,
        py: { xs: 0, sm: 0.5 },
        border: 1,
        borderColor: "divider",
        borderRadius: `${radius.pill}px`,
        whiteSpace: "nowrap",
      }}
    >
      {page && (
        <>
          <Typography
            variant="body2"
            data-testid="preview-page"
            sx={{ px: 1.25, fontWeight: 500, fontVariantNumeric: "tabular-nums" }}
          >
            {short
              ? t("preview.pageOfShort", { page: page.current, count: page.count })
              : t("preview.pageOf", { page: page.current, count: page.count })}
          </Typography>
          <Divider orientation="vertical" flexItem sx={{ my: { xs: 1.25, sm: 0.5 }, mr: 0.25 }} />
        </>
      )}
      {button("zoom_out", t("preview.zoomOut"), onZoomOut, !canZoomOut)}
      {!short && (
        <Typography
          variant="body2"
          data-testid="preview-zoom"
          color="text.secondary"
          sx={{ minWidth: 44, textAlign: "center", fontVariantNumeric: "tabular-nums" }}
        >
          {t("preview.percent", { percent: Math.round(scale * 100) })}
        </Typography>
      )}
      {button("zoom_in", t("preview.zoomIn"), onZoomIn, !canZoomIn)}
      {button("fit_width", t("preview.fitWidth"), onFit, fitted)}
      {rotation && (
        <>
          <Divider orientation="vertical" flexItem sx={{ my: { xs: 1.25, sm: 0.5 }, mx: 0.25 }} />
          <RotateButtons {...rotation} />
        </>
      )}
    </Paper>
  );
}

function RotateButtons({ busy, onRotate, pressed }: ToolbarRotation) {
  const { t } = useTranslation("detail");
  const left = useRef<HTMLButtonElement>(null);
  const right = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // Nobody is moved who has gone somewhere else meanwhile.
    if (pressed.current !== null && document.activeElement === document.body) {
      (pressed.current === 270 ? left : right).current?.focus({ preventScroll: true });
    }
    pressed.current = null;
  }, [pressed]);
  const button = (
    icon: IconName,
    label: string,
    degrees: QuarterTurn,
    ref: RefObject<HTMLButtonElement | null>,
  ) => (
    <Tooltip title={label}>
      {/* Not disabled while the file is being turned: that would drop the focus. */}
      <IconButton
        ref={ref}
        size="small"
        aria-label={label}
        aria-busy={busy === degrees}
        // A press does nothing meanwhile, and a screen reader says so.
        aria-disabled={busy !== null}
        onClick={() => {
          if (busy !== null) return;
          pressed.current = degrees;
          void onRotate(degrees).then((turned) => {
            // No other toolbar comes, and one that comes later for another reason leaves the focus alone.
            if (!turned) pressed.current = null;
          });
        }}
        sx={{ borderRadius: `${radius.pill}px` }}
      >
        {busy === degrees ? (
          <CircularProgress color="inherit" size={iconSize.md} />
        ) : (
          <MaterialSymbol icon={icon} size={iconSize.md} />
        )}
      </IconButton>
    </Tooltip>
  );
  return (
    <>
      {button("rotate_left", t("preview.rotateLeft"), 270, left)}
      {button("rotate_right", t("preview.rotateRight"), 90, right)}
    </>
  );
}
