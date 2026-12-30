import CircularProgress from "@mui/material/CircularProgress";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import { useTranslation } from "react-i18next";
import MaterialSymbol from "@/components/MaterialSymbol";
import { iconSize, radius } from "@/theme";

interface Props {
  onClick: () => void;
  disabled?: boolean;
  loading?: boolean;
}

/**
 * Without its words, for which there is no room. Outlined, so that it does not compete with the filled
 * one beside it. The icon is not a scanner: nobody has to put the paper in once more.
 */
export default function AnalyseAgainButton({ onClick, disabled = false, loading = false }: Props) {
  const { t } = useTranslation("detail");
  const label = t("actions.analyse");
  return (
    <Tooltip title={label}>
      {/* A disabled button shows no tooltip of its own. */}
      <span>
        <IconButton
          aria-label={label}
          disabled={disabled}
          onClick={onClick}
          sx={{
            borderRadius: `${radius.pill}px`,
            // Inside, so that it is as large as the others.
            boxShadow: ({ palette }) => `inset 0 0 0 1px ${palette.divider}`,
            color: "primary.main",
          }}
        >
          {loading ? (
            <CircularProgress color="inherit" size={iconSize.md} />
          ) : (
            <MaterialSymbol icon="wand_stars" size={iconSize.md} />
          )}
        </IconButton>
      </span>
    </Tooltip>
  );
}
