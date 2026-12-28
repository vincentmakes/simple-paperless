import Autocomplete from "@mui/material/Autocomplete";
import Box from "@mui/material/Box";
import TextField from "@mui/material/TextField";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useReferenceData } from "@/hooks/useReferenceData";
import {
  buildStoragePathTree,
  storagePathsInside,
  type StoragePathNode,
} from "@/lib/storagePathTree";
import { flattenTree } from "@/lib/tree";
import { someNames } from "./someNames";

interface Props {
  /** Full names as in "Finance/Taxes"; empty is the top. It need not exist yet. */
  value: string;
  onChange: (value: string) => void;
  /** The entry that is put somewhere: it cannot go into itself. */
  node?: StoragePathNode;
  /** The full name that comes of it, once there is one. */
  savedAs: string;
  /** Say what happens to the storage paths inside `node`: `folder` when it is nothing but them. */
  moves?: "folder" | "inside";
  error?: string;
  disabled?: boolean;
}

/** The folder a storage path or another folder is in, and what saving does. */
export default function FolderField({ value, onChange, node, savedAs, moves, error, disabled }: Props) {
  const { t, i18n } = useTranslation("manage");
  const { storagePaths } = useReferenceData();
  const options = useMemo(
    () =>
      flattenTree(buildStoragePathTree(storagePaths, i18n.resolvedLanguage))
        .filter(({ key }) => !node || (key !== node.key && !key.startsWith(`${node.key}/`)))
        .map(({ fullName }) => fullName),
    [storagePaths, node, i18n.resolvedLanguage],
  );
  return (
    <Autocomplete
      freeSolo
      fullWidth
      forcePopupIcon
      disabled={disabled}
      options={options}
      value={value || null}
      inputValue={value}
      onInputChange={(_, text) => onChange(text)}
      clearText={t("common:picker.clear")}
      openText={t("common:picker.open")}
      closeText={t("common:actions.close")}
      renderInput={(params) => (
        <TextField
          {...params}
          label={t("form.folder")}
          placeholder={t("common:picker.none")}
          error={Boolean(error)}
          helperText={
            error ?? (
              <>
                {!savedAs
                  ? t("form.folderHint")
                  : moves === "folder"
                    ? t("form.folderSavedAs", { name: savedAs })
                    : t("form.savedAs", { name: savedAs })}
                {/* There from the start, so that a screen reader reads out what comes into it. */}
                <Box component="span" aria-live="polite" sx={{ display: "block" }}>
                  {node && moves && <InsideNote node={node} moves={moves} />}
                </Box>
              </>
            )
          }
        />
      )}
    />
  );
}

/** How many storage paths go along, and which stay because the user may not change them. */
function InsideNote({ node, moves }: { node: StoragePathNode; moves: "folder" | "inside" }) {
  const { t, i18n } = useTranslation("manage");
  const inside = storagePathsInside(node);
  const staying = inside.filter((item) => !item.user_can_change).map((item) => item.name);
  const count = inside.length - staying.length;
  const { names, more } = someNames(staying, i18n.resolvedLanguage);
  return (
    <>
      {count > 0 && (moves === "folder" ? t("form.folderMoves", { count }) : t("form.insideMoves", { count }))}
      {staying.length > 0 && (
        <Box component="span" sx={{ display: "block", color: "text.primary" }}>
          {more > 0
            ? t("form.insideStaysAndMore", { names, count: more })
            : t("form.insideStays", { names, count: staying.length })}
        </Box>
      )}
    </>
  );
}
