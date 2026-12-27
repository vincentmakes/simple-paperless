import { styled, type SxProps, type Theme } from "@mui/material/styles";
import type { ComponentPropsWithRef } from "react";
import { ICON_PATHS, type IconName } from "./icons.generated";

export type { IconName };

export interface MaterialSymbolProps extends Omit<ComponentPropsWithRef<"svg">, "color"> {
  icon: IconName;
  /** Pixels; pick a step of `iconSize`. */
  size?: number;
  /** A theme colour such as `text.secondary` or `primary.main`. Default: the text's own. */
  color?: string;
  sx?: SxProps<Theme>;
}

const Svg = styled("svg")({ display: "block", flexShrink: 0 });

/**
 * A Material Symbols icon as inline SVG. Decorative by definition: the control
 * around it carries the label. Register more names in `scripts/icon-names.json`.
 */
export default function MaterialSymbol({
  icon,
  size = 24,
  color = "inherit",
  sx,
  ...rest
}: MaterialSymbolProps) {
  return (
    <Svg
      viewBox="0 -960 960 960"
      width={size}
      height={size}
      fill="currentColor"
      aria-hidden
      focusable="false"
      data-icon={icon}
      sx={[{ color }, ...(Array.isArray(sx) ? sx : [sx])]}
      {...rest}
    >
      <path d={ICON_PATHS[icon]} />
    </Svg>
  );
}
