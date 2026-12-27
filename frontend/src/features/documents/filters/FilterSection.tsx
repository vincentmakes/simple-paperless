import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Collapse from "@mui/material/Collapse";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import MaterialSymbol, { type IconName } from "@/components/MaterialSymbol";
import { iconSize, layout } from "@/theme";
import CountBadge from "../CountBadge";

export interface FilterSectionProps {
  icon: IconName;
  label: string;
  /** Active filters in here; the clear button shows while there are any. */
  count: number;
  open: boolean;
  onToggle: () => void;
  onClear: () => void;
  /** A small control of the section itself, before the clear button. */
  action?: ReactNode;
  children: ReactNode;
}

export default function FilterSection({
  icon,
  label,
  count,
  open,
  onToggle,
  onClear,
  action,
  children,
}: FilterSectionProps) {
  const { t } = useTranslation("documents");
  const id = useId();
  const clearLabel = t("filters.clearSection", { section: label });
  return (
    <Box component="section" sx={{ borderBottom: 1, borderColor: "divider" }}>
      <Box sx={{ display: "flex", alignItems: "center", pr: 1 }}>
        <ButtonBase
          disableRipple
          onClick={onToggle}
          aria-expanded={open}
          aria-controls={id}
          sx={{
            flex: 1,
            minWidth: 0,
            minHeight: { xs: layout.touchTarget + 4, sm: 44 },
            pl: 2,
            pr: 1,
            gap: 1.25,
            justifyContent: "flex-start",
            "&.Mui-focusVisible": { outlineOffset: -3 },
          }}
        >
          <MaterialSymbol
            icon={icon}
            size={iconSize.sm}
            color={count ? "primary.main" : "text.secondary"}
          />
          <Typography component="span" sx={{ fontSize: 14, fontWeight: 600 }} noWrap>
            {label}
          </Typography>
          {count > 0 && <CountBadge count={count} label={t("filters.activeCount", { count })} />}
          <Box sx={{ flex: 1 }} />
          <MaterialSymbol
            icon="keyboard_arrow_down"
            size={iconSize.md}
            color="text.secondary"
            sx={{ transform: open ? "rotate(180deg)" : "none", transition: "transform 150ms" }}
          />
        </ButtonBase>
        {open && action}
        {count > 0 && (
          <Tooltip title={clearLabel}>
            <IconButton size="small" onClick={onClear} aria-label={clearLabel}>
              <MaterialSymbol icon="filter_alt_off" size={iconSize.sm} />
            </IconButton>
          </Tooltip>
        )}
      </Box>
      <Collapse in={open} id={id} unmountOnExit>
        <Box sx={{ px: 2, pb: 2, pt: 0.25 }}>{children}</Box>
      </Collapse>
    </Box>
  );
}
