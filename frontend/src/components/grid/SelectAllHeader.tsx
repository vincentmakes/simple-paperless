import Box from "@mui/material/Box";
import { useContext } from "react";
import { useTranslation } from "react-i18next";
import { GroupHeaderContext } from "./groupHeaderContext";
import SelectionCheckbox from "./SelectionCheckbox";

/** Header of the checkbox column. The grid's own box would miss collapsed rows. */
export default function SelectAllHeader() {
  const { t } = useTranslation("documents");
  const { selection, selectableIds } = useContext(GroupHeaderContext);
  if (!selection) return null;
  return (
    <Box sx={{ display: "flex" }}>
      <SelectionCheckbox store={selection} ids={selectableIds} label={t("grid.selectAll")} />
    </Box>
  );
}
