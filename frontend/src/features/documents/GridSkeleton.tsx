import Box from "@mui/material/Box";
import Skeleton from "@mui/material/Skeleton";
import { useTranslation } from "react-i18next";
import { layout } from "@/theme";
import { PHONE_ROW as P } from "./phoneRowHeight";

/** Widths that look like text of varying length, without being random per render. */
const WIDTHS = [62, 48, 74, 55, 68, 42, 58, 70, 50, 64, 46, 72, 60, 52, 66, 57];

/** Rows in the shape of the ones to come. */
export default function GridSkeleton({ phone }: { phone: boolean }) {
  const { t } = useTranslation();
  return (
    <Box role="status" aria-label={t("states.loading")} sx={{ height: "100%", overflow: "hidden" }}>
      {!phone && <Box sx={{ height: 40, borderBottom: 1, borderColor: "divider" }} />}
      {WIDTHS.map((width, i) => (phone ? <PhoneBones key={i} width={width} /> : <Bones key={i} width={width} />))}
    </Box>
  );
}

function Bones({ width }: { width: number }) {
  return (
    <Box
      sx={{
        display: "flex",
        alignItems: "center",
        gap: 3,
        height: layout.gridRowHeight,
        px: 1.75,
        borderBottom: 1,
        borderColor: "divider",
      }}
    >
      <Skeleton variant="rounded" width={16} height={16} sx={{ borderRadius: "4px" }} />
      <Skeleton variant="rounded" width={16} height={20} sx={{ borderRadius: "4px" }} />
      <Box sx={{ flex: 1 }}>
        <Skeleton width={`${width}%`} />
      </Box>
      <Skeleton width={110} />
      <Skeleton width={80} />
      <Box sx={{ width: 170, display: "flex", gap: 0.5 }}>
        <Skeleton variant="rounded" width={width} height={22} />
        <Skeleton variant="rounded" width={52} height={22} />
      </Box>
      <Skeleton width={84} />
      <Skeleton width={84} />
    </Box>
  );
}

function PhoneBones({ width }: { width: number }) {
  return (
    <Box
      sx={{
        display: "flex",
        gap: `${P.gap}px`,
        px: `${P.paddingX}px`,
        py: `${P.paddingY}px`,
        borderBottom: 1,
        borderColor: "divider",
      }}
    >
      <Skeleton variant="rounded" width={P.thumbWidth} height={P.thumbHeight} sx={{ borderRadius: "6px" }} />
      <Box sx={{ flex: 1 }}>
        <Skeleton width={`${width + 20}%`} height={P.titleLine} />
        <Skeleton width={`${width}%`} height={P.metaLine} />
        <Skeleton variant="rounded" width={64} height={20} sx={{ mt: 1 }} />
      </Box>
    </Box>
  );
}
