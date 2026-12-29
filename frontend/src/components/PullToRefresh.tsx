import Box from "@mui/material/Box";
import CircularProgress from "@mui/material/CircularProgress";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import MaterialSymbol from "@/components/MaterialSymbol";
import { iconSize, motion, shadow } from "@/theme";

/** The round mark that comes down with the finger. */
const SIZE = 40;
/** Its distance from the top edge while the work runs. */
const REST = 16;
/** The mark moves half as far as the finger, so that the pull feels like one against a spring. */
const RESISTANCE = 0.5;
/** With the mark this far down, letting go refreshes. */
const THRESHOLD = 64;
const MAX = 96;
/** A finger that has moved less than this has not said yet where it is going. */
const SLOP = 8;
/** A refresh that is over at once would look as if nothing had happened. */
const MIN_SPIN_MS = 500;
/** What a touch reports after it has begun. */
const FOLLOWED = ["touchmove", "touchend", "touchcancel"] as const;

export interface PullToRefreshProps {
  /** Starts the refresh, and reports its own failures. A promise keeps the mark until it settles. */
  onRefresh: () => void | Promise<unknown>;
  /** For work that is known as state and not as a promise: the mark stays while this is true. */
  refreshing?: boolean;
}

/** Whether nothing between the finger and `host` is scrolled down: only then is a pull not a scroll. */
function atTop(target: Element, host: HTMLElement): boolean {
  for (let element: Element | null = target; element; element = element.parentElement) {
    // Below one pixel is the rest of a bounce, or a fraction on a dense screen.
    if (element.scrollTop >= 1) return false;
    if (element === host) return true;
  }
  return false;
}

/**
 * Pulling down on a touch screen refreshes: the app has turned the browser's own gesture off, and an
 * installed app has no reload button. Put it into the element that is pulled, which has to be
 * positioned and must not scroll itself: the mark is drawn at its top edge, and what scrolls is
 * expected inside. A gesture cannot be all there is: a button or a visit has to refresh as well.
 */
export default function PullToRefresh({ onRefresh, refreshing = false }: PullToRefreshProps) {
  const { t } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  /** How far down the finger has the mark, or `null` without a finger. */
  const [pull, setPull] = useState<number | null>(null);
  /** A refresh that was pulled for. `settled`: only `refreshing` keeps the mark now. */
  const [run, setRun] = useState<{ settled: boolean } | null>(null);
  const spinning = run !== null;
  const latest = useRef({ onRefresh, spinning });
  useEffect(() => {
    latest.current = { onRefresh, spinning };
  });

  // Later work of the page is not this pull's any more.
  useEffect(() => {
    if (run?.settled && !refreshing) setRun(null);
  }, [run, refreshing]);

  useEffect(() => {
    const host = box.current?.parentElement;
    if (!host) return;
    let mounted = true;
    let touch: { x: number; y: number; target: Element } | null = null;
    let pulling = false;
    let pulled = 0;

    const giveUp = () => {
      if (touch) for (const type of FOLLOWED) touch.target.removeEventListener(type, fromRemoved);
      touch = null;
      pulling = false;
      setPull(null);
    };
    const refresh = () => {
      setRun({ settled: false });
      const pause = new Promise((resolve) => window.setTimeout(resolve, MIN_SPIN_MS));
      const settle = () => {
        if (mounted) setRun((current) => current && { settled: true });
      };
      // A failure is the page's to show, and ends the mark like a success.
      void Promise.all([onceDone(latest.current.onRefresh), pause]).then(settle);
    };

    const onTouchStart = (event: TouchEvent) => {
      // A second finger is a pinch, not a pull.
      giveUp();
      const { target } = event;
      if (event.touches.length !== 1 || latest.current.spinning) return;
      if (!(target instanceof Element) || !atTop(target, host)) return;
      const [{ clientX, clientY }] = event.touches;
      touch = { x: clientX, y: clientY, target };
      for (const type of FOLLOWED) target.addEventListener(type, fromRemoved, { passive: false });
    };
    const onTouchMove = (event: TouchEvent) => {
      if (!touch) return;
      const [{ clientX, clientY }] = event.touches;
      const dx = clientX - touch.x;
      const dy = clientY - touch.y;
      if (!pulling) {
        const down = dy > Math.abs(dx);
        if (Math.max(Math.abs(dx), Math.abs(dy)) < SLOP) {
          // Not decided yet, but a scroll that starts now could not be stopped later.
          if (down && event.cancelable) event.preventDefault();
          return;
        }
        // Up or sideways is scrolling, and stays so until the finger is lifted.
        if (!down) {
          giveUp();
          return;
        }
        pulling = true;
      }
      // Back above where it began: the touch is the list's again. So it is when the browser
      // scrolls already, as during a bounce on iOS: list and mark would move together.
      if (dy <= 0 || !event.cancelable) {
        giveUp();
        return;
      }
      // Otherwise the list is dragged along, and bounces on iOS.
      event.preventDefault();
      pulled = Math.min(MAX, (dy - SLOP) * RESISTANCE);
      setPull(pulled);
    };
    const onTouchEnd = () => {
      const far = pulling && pulled >= THRESHOLD;
      giveUp();
      if (far) refresh();
    };
    /**
     * A touch stays with the element it began on. Once that is taken out of the page, as a
     * placeholder is when the rows arrive, nothing of it comes by the host any more.
     */
    function fromRemoved(event: Event) {
      if (!touch || host?.contains(touch.target)) return;
      if (event.type === "touchmove") onTouchMove(event as TouchEvent);
      else if (event.type === "touchend") onTouchEnd();
      else giveUp();
    }

    // React attaches touch listeners as passive ones, which cannot prevent the scroll.
    host.addEventListener("touchstart", onTouchStart, { passive: true });
    host.addEventListener("touchmove", onTouchMove, { passive: false });
    host.addEventListener("touchend", onTouchEnd);
    host.addEventListener("touchcancel", giveUp);
    return () => {
      mounted = false;
      giveUp();
      host.removeEventListener("touchstart", onTouchStart);
      host.removeEventListener("touchmove", onTouchMove);
      host.removeEventListener("touchend", onTouchEnd);
      host.removeEventListener("touchcancel", giveUp);
    };
  }, []);

  const armed = pull !== null && pull >= THRESHOLD;
  /** The lower edge of the mark, from the top edge of the host. */
  const reach = pull ?? (spinning ? REST + SIZE : 0);
  return (
    <Box
      ref={box}
      sx={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        // The mark at its lowest, and its shadow. What is above the host stays clear of it.
        height: MAX + 24,
        overflow: "hidden",
        pointerEvents: "none",
        zIndex: "fab",
      }}
    >
      <Box
        data-testid="pull-mark"
        sx={{
          display: "grid",
          placeItems: "center",
          width: SIZE,
          height: SIZE,
          mx: "auto",
          borderRadius: "50%",
          bgcolor: "background.paper",
          border: 1,
          borderColor: "divider",
          boxShadow: shadow.mid,
          color: armed ? "primary.main" : "text.secondary",
          opacity: reach > 0 ? 1 : 0,
          transform: `translateY(${reach - SIZE}px)`,
          // Under a finger it follows at once.
          transition: pull === null ? `transform ${motion.standard}ms, opacity ${motion.standard}ms` : "none",
        }}
      >
        {spinning ? (
          <CircularProgress size={iconSize.md} aria-label={t("states.refreshing")} />
        ) : (
          <Box sx={{ display: "flex", transform: `rotate(${((pull ?? 0) / THRESHOLD) * 270}deg)` }}>
            <MaterialSymbol icon="refresh" size={iconSize.md} />
          </Box>
        )}
      </Box>
    </Box>
  );
}

/** Settles when `work` is over, however it ends. */
async function onceDone(work: () => void | Promise<unknown>): Promise<void> {
  try {
    await work();
  } catch {
    // Reported where it happened.
  }
}
