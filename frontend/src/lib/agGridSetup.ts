/**
 * AG Grid: module registration and the two themes. Community edition only.
 *
 * Import this from the file that renders `<AgGridReact>`, and only from code
 * that loads with a page: an eager import would put the grid into the bundle
 * of every page.
 *
 * Row grouping, the room of the title and the marks on rows hang on the DOM of
 * this major version: one element that scrolls both ways, with the column header
 * in it, and one element per row. The names are in `components/grid/agGridDom.ts`.
 * None of this is a public interface, and 36 replaced all of it, so check it in a
 * browser when the major changes: a selector that matches nothing says nothing.
 */
import {
  AllCommunityModule,
  ModuleRegistry,
  enableDevValidations,
  provideGlobalGridOptions,
  themeQuartz,
} from "ag-grid-community";
import {
  brand,
  divider,
  layout,
  surface,
  text,
  typography,
  type ThemeMode,
} from "@/theme/tokens";

ModuleRegistry.registerModules([AllCommunityModule]);

// Without this the grid ignores an unknown or conflicting option in silence, and its messages are bare
// numbers. On the console only: its panel would lie over the rows and be found by tests. A production
// build drops it.
if (import.meta.env.DEV) enableDevValidations({ showOverlayOn: [] });

// Popups open in <body>, outside the grid's own scrolling and stacking.
provideGlobalGridOptions({
  popupParent: typeof document === "undefined" ? undefined : document.body,
});

function gridTheme(mode: ThemeMode) {
  const accent = mode === "dark" ? brand.primaryLight : brand.primary;
  return themeQuartz.withParams({
    browserColorScheme: mode,
    fontFamily: typography.fontFamily,
    fontSize: layout.gridFontSize,
    dataFontSize: layout.gridFontSize,
    accentColor: accent,
    backgroundColor: surface[mode].paper,
    foregroundColor: text[mode].primary,
    textColor: text[mode].primary,
    borderColor: divider[mode],
    borderRadius: 4,
    // The page draws the frame around the grid.
    wrapperBorder: false,
    wrapperBorderRadius: 0,
    rowHeight: layout.gridRowHeight,
    rowBorder: { color: divider[mode] },
    columnBorder: false,
    oddRowBackgroundColor: surface[mode].paper,
    rowHoverColor: surface[mode].default,
    selectedRowBackgroundColor: { ref: "accentColor", mix: mode === "dark" ? 0.14 : 0.1 },
    headerHeight: 40,
    headerFontSize: 12.5,
    headerFontWeight: 600,
    headerTextColor: text[mode].secondary,
    headerBackgroundColor: surface[mode].paper,
    headerCellHoverBackgroundColor: surface[mode].default,
    headerColumnResizeHandleColor: divider[mode],
    headerColumnResizeHandleHeight: "40%",
    cellHorizontalPadding: layout.gridCellPadding,
    iconSize: 16,
    checkboxBorderRadius: 4,
    checkboxUncheckedBorderColor: text[mode].secondary,
    checkboxUncheckedBackgroundColor: "transparent",
    checkboxCheckedShapeColor: surface[mode].paper,
  });
}

export const gridThemes = { light: gridTheme("light"), dark: gridTheme("dark") } as const;
