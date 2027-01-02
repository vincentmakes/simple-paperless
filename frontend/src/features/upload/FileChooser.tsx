import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import { alpha } from "@mui/material/styles";
import { useRef, useState, type ChangeEvent } from "react";
import { useTranslation } from "react-i18next";
import MaterialSymbol from "@/components/MaterialSymbol";
import { useLatestRequest } from "@/hooks/useLatestRequest";
import { useNativeCapabilities } from "@/hooks/useNativeCapabilities";
import { useNotify } from "@/hooks/useNotify";
import { useIsPhone } from "@/hooks/useViewport";
import { formatBytes } from "@/lib/formatBytes";
import { scanDocument } from "@/lib/nativeShell";
import { iconSize, radius } from "@/theme";

interface Props {
  maxBytes: number;
  /** Files are chosen already: take less room. */
  compact: boolean;
  onFiles: (files: File[]) => void;
}

/**
 * Where files come from: the picker, the camera on a phone, or the document
 * scanner of the native app. Dropping is handled by the whole window, so this
 * zone only says that it is possible.
 */
export default function FileChooser({ maxBytes, compact, onFiles }: Props) {
  const { t } = useTranslation("upload");
  const isPhone = useIsPhone();
  const notify = useNotify();
  const { scan: canScan } = useNativeCapabilities();
  const { run } = useLatestRequest();
  const [scanning, setScanning] = useState(false);
  const files = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);

  const take = (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = Array.from(event.target.files ?? []);
    // The same file can be chosen again after it was removed.
    event.target.value = "";
    if (chosen.length > 0) onFiles(chosen);
  };
  const scan = async () => {
    setScanning(true);
    try {
      await run(async ({ signal, isCurrent }) => {
        const file = await scanDocument({ signal });
        if (file && isCurrent()) onFiles([file]);
      });
    } catch {
      notify.error(t("drop.scanFailed"));
    }
    setScanning(false);
  };
  const size = formatBytes(maxBytes);

  return (
    <Box
      sx={(theme) => ({
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        textAlign: "center",
        gap: 1.5,
        px: 2,
        py: compact ? 2 : { xs: 4, sm: 5 },
        border: `1.5px dashed ${alpha(theme.palette.primary.main, 0.45)}`,
        borderRadius: `${radius.surface}px`,
        bgcolor: alpha(theme.palette.primary.main, 0.05),
      })}
    >
      {!compact && (
        <>
          <Box
            sx={{
              display: "grid",
              placeItems: "center",
              width: 64,
              height: 64,
              borderRadius: "50%",
              color: "primary.main",
              bgcolor: (theme) => alpha(theme.palette.primary.main, 0.14),
            }}
          >
            <MaterialSymbol icon="cloud_upload" size={iconSize.xl} />
          </Box>
          <Box>
            {!isPhone && (
              <Typography variant="h6" component="p">
                {t("drop.title")}
              </Typography>
            )}
            <Typography variant="body2" color="text.secondary">
              {isPhone ? t("drop.hintPhone", { size }) : t("drop.hint", { size })}
            </Typography>
          </Box>
        </>
      )}
      <Box
        sx={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "center",
          gap: 1,
          width: isPhone ? "100%" : "auto",
          "& > button": { flex: isPhone ? "1 1 140px" : "none" },
        }}
      >
        <Button
          variant={compact ? "outlined" : "contained"}
          onClick={() => files.current?.click()}
          startIcon={<MaterialSymbol icon={compact ? "add" : "folder_open"} size={iconSize.sm} />}
        >
          {compact ? t("drop.chooseMore") : t("drop.choose")}
        </Button>
        {canScan && (
          <Button
            variant="outlined"
            onClick={() => void scan()}
            loading={scanning}
            loadingPosition="start"
            startIcon={<MaterialSymbol icon="document_scanner" size={iconSize.sm} />}
          >
            {t("drop.scan")}
          </Button>
        )}
        {isPhone && (
          <Button
            variant="outlined"
            onClick={() => camera.current?.click()}
            startIcon={<MaterialSymbol icon="photo_camera" size={iconSize.sm} />}
          >
            {t("drop.photo")}
          </Button>
        )}
      </Box>
      <input
        ref={files}
        type="file"
        multiple
        hidden
        aria-label={t("drop.choose")}
        onChange={take}
      />
      {isPhone && (
        <input
          ref={camera}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          aria-label={t("drop.photo")}
          onChange={take}
        />
      )}
    </Box>
  );
}
