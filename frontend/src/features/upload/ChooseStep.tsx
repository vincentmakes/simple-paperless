import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useTranslation } from "react-i18next";
import EntityPicker from "@/components/EntityPicker";
import MaterialSymbol from "@/components/MaterialSymbol";
import TagPicker from "@/components/TagPicker";
import { useAuth } from "@/hooks/useAuth";
import { formatBytes } from "@/lib/formatBytes";
import { iconSize } from "@/theme";
import FileChooser from "./FileChooser";
import FileRow from "./FileRow";
import type { Rejection, UploadDetails } from "./uploadFiles";

interface Props {
  files: File[];
  rejected: Rejection[];
  details: UploadDetails;
  maxBytes: number;
  onAdd: (files: File[]) => void;
  onRemove: (file: File) => void;
  onDetails: (change: Partial<UploadDetails>) => void;
}

/** Choosing the files and, once there are some, what is known about them. */
export default function ChooseStep({
  files,
  rejected,
  details,
  maxBytes,
  onAdd,
  onRemove,
  onDetails,
}: Props) {
  const { t } = useTranslation("upload");
  const { can } = useAuth();
  const size = formatBytes(maxBytes);
  return (
    <Stack spacing={2}>
      <FileChooser maxBytes={maxBytes} compact={files.length > 0} onFiles={onAdd} />
      {rejected.length > 0 && (
        <Alert severity="warning">
          {rejected.map(({ name, reason }, index) => (
            <Box key={index} sx={{ overflowWrap: "anywhere" }}>
              {reason === "tooLarge"
                ? t("rejected.tooLarge", { name, size })
                : t("rejected.empty", { name })}
            </Box>
          ))}
        </Alert>
      )}
      {files.length > 0 && (
        <>
          <Box component="ul" aria-label={t("files.label")} sx={{ m: 0, p: 0, listStyle: "none" }}>
            {files.map((file) => (
              <FileRow
                key={`${file.name}-${file.size}-${file.lastModified}`}
                icon="draft"
                name={file.name}
                detail={formatBytes(file.size)}
                action={
                  <IconButton
                    size="small"
                    aria-label={t("files.remove", { name: file.name })}
                    onClick={() => onRemove(file)}
                  >
                    <MaterialSymbol icon="close" size={iconSize.sm} />
                  </IconButton>
                }
              />
            ))}
          </Box>
          <Box>
            <Typography variant="subtitle2" component="h3">
              {t("details.heading")}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {files.length === 1 ? t("details.hintOne") : t("details.hintMany")}
            </Typography>
          </Box>
          <Box
            sx={{
              display: "grid",
              gap: 2.5,
              gridTemplateColumns: { xs: "minmax(0, 1fr)", sm: "repeat(2, minmax(0, 1fr))" },
              "& > .wide": { gridColumn: "1 / -1" },
            }}
          >
            {files.length === 1 && (
              <TextField
                className="wide"
                label={t("details.title")}
                value={details.title}
                placeholder={files[0].name.replace(/\.[^.]+$/, "")}
                onChange={(event) => onDetails({ title: event.target.value })}
                slotProps={{ htmlInput: { maxLength: 128 } }}
              />
            )}
            <EntityPicker
              kind="correspondents"
              value={details.correspondent}
              onChange={(correspondent) => onDetails({ correspondent })}
            />
            <EntityPicker
              kind="documentTypes"
              value={details.documentType}
              onChange={(documentType) => onDetails({ documentType })}
            />
            <Box className="wide">
              <TagPicker value={details.tags} onChange={(tags) => onDetails({ tags })} />
            </Box>
            {can("view_storagepath") && (
              <EntityPicker
                kind="storagePaths"
                value={details.storagePath}
                onChange={(storagePath) => onDetails({ storagePath })}
                helperText={t("details.storagePathHint")}
              />
            )}
            <TextField
              label={t("details.created")}
              type="date"
              value={details.created}
              onChange={(event) => onDetails({ created: event.target.value })}
            />
          </Box>
        </>
      )}
    </Stack>
  );
}
