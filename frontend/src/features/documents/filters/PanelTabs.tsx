import Box from "@mui/material/Box";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { layout, radius } from "@/theme";
import type { SidebarTab } from "../prefs";

export interface PanelTab {
  key: SidebarTab;
  label: string;
  /** Something is set in here: a dot, and these words for who cannot see it. */
  mark?: string;
}

export interface PanelTabsProps {
  tabs: readonly PanelTab[];
  value: SidebarTab;
  onChange: (tab: SidebarTab) => void;
  /** Beside the tabs. */
  action?: ReactNode;
  /** The content of the selected tab. It scrolls by itself unless `flow` is set. */
  children: ReactNode;
  /** In a sheet: tabs share the width, and the sheet scrolls. */
  flow?: boolean;
}

/** The tabs beside the list, or in the sheet of a phone, and what the selected one shows. */
export default function PanelTabs(props: PanelTabsProps) {
  const { tabs, value, onChange, action, children, flow = false } = props;
  const { t } = useTranslation("documents");
  const id = useId();
  const height = flow ? layout.touchTarget + 4 : 60;
  return (
    <>
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          flexShrink: 0,
          pl: flow ? 0 : 0.5,
          pr: flow ? 0 : 1,
          borderBottom: 1,
          borderColor: "divider",
          bgcolor: "background.paper",
          ...(flow && { position: "sticky", top: 0, zIndex: 1 }),
        }}
      >
        <Tabs
          value={value}
          onChange={(_, next: SidebarTab) => onChange(next)}
          variant={flow ? "fullWidth" : "standard"}
          aria-label={t("panelTabs.label")}
          sx={{ flex: 1, minWidth: 0, minHeight: height, mb: "-1px" }}
        >
          {tabs.map(({ key, label, mark }) => (
            <Tab
              key={key}
              value={key}
              id={`${id}-tab-${key}`}
              // The others are not in the page.
              aria-controls={key === value ? `${id}-panel` : undefined}
              aria-label={mark ? `${label}, ${mark}` : undefined}
              label={
                <Box component="span" sx={{ position: "relative" }}>
                  {label}
                  {mark && (
                    <Box
                      component="span"
                      data-testid={`${key}-mark`}
                      sx={{
                        position: "absolute",
                        top: 1,
                        insetInlineStart: "calc(100% + 3px)",
                        width: 6,
                        height: 6,
                        borderRadius: `${radius.pill}px`,
                        bgcolor: "primary.main",
                      }}
                    />
                  )}
                </Box>
              }
              sx={{
                minHeight: height,
                minWidth: 0,
                px: flow ? 1 : 1.5,
                fontSize: 14,
                "&.Mui-focusVisible": { outlineOffset: -4 },
              }}
            />
          ))}
        </Tabs>
        {action}
      </Box>
      <Box
        role="tabpanel"
        id={`${id}-panel`}
        aria-labelledby={`${id}-tab-${value}`}
        // Each tab starts at its top.
        key={value}
        sx={flow ? undefined : { flex: 1, minHeight: 0, overflowY: "auto", scrollbarWidth: "thin" }}
      >
        {children}
      </Box>
    </>
  );
}
