import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import Skeleton from "@mui/material/Skeleton";
import { useContext, useState } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router";
import { ApiError } from "@/api/client";
import EmptyState from "@/components/EmptyState";
import ErrorState from "@/components/ErrorState";
import PreviewSkeleton from "@/components/filePreview/PreviewSkeleton";
import MaterialSymbol from "@/components/MaterialSymbol";
import { RotateContext } from "@/features/documents/rotateContext";
import { useDocumentNavigation } from "@/features/documents/useDocumentNavigation";
import { useApiQuery } from "@/hooks/useApiQuery";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useIsPhone } from "@/hooks/useViewport";
import { iconSize, layout } from "@/theme";
import type { DocumentDetail } from "@/types";
import DocumentView from "./DocumentView";

export default function DocumentDetailPage() {
  const { t } = useTranslation("detail");
  const { id = "" } = useParams();
  const known = /^\d{1,15}$/.test(id);
  const { data, error, refetch } = useApiQuery<DocumentDetail>(known ? `/documents/${id}` : null, {
    keepPreviousData: false,
  });
  /** The server's answer to the last save, newer than what was loaded. */
  const [saved, setSaved] = useState<DocumentDetail | null>(null);
  /** And that with the turned file. It comes in this way as loading again would drop what is typed. */
  const turned = useContext(RotateContext)?.turned.get(Number(id));
  const current = [data, turned, saved].filter((d) => d && d.id === Number(id)) as DocumentDetail[];
  // The address changes a moment before the data does.
  const document = current.sort((a, b) => a.modified.localeCompare(b.modified)).at(-1);

  const notFound = !known || (error instanceof ApiError && error.code === "not_found");
  usePageTitle(document?.title ?? (notFound ? t("notFound.title") : ""));

  if (document) return <DocumentView key={document.id} document={document} onSaved={setSaved} />;
  if (notFound) return <Placeholder kind="notFound" />;
  if (error) return <Placeholder kind="error" error={error} onRetry={refetch} />;
  return <Placeholder kind="loading" />;
}

type PlaceholderProps =
  | { kind: "loading" }
  | { kind: "notFound" }
  | { kind: "error"; error: Error; onRetry: () => void };

/** The page while there is no document to show. Back always works. */
function Placeholder(props: PlaceholderProps) {
  const { t } = useTranslation("detail");
  const isPhone = useIsPhone();
  const { closeDocument } = useDocumentNavigation();
  const back = (
    <Button variant={props.kind === "error" ? "text" : "outlined"} onClick={closeDocument}>
      {t("back")}
    </Button>
  );
  return (
    <Box
      sx={(theme) => ({
        display: "flex",
        flexDirection: "column",
        bgcolor: "background.default",
        ...(isPhone
          ? { position: "fixed", inset: 0, zIndex: theme.zIndex.appBar + 1 }
          : { height: "100%" }),
      })}
    >
      <Box
        sx={{
          flexShrink: 0,
          display: "flex",
          alignItems: "center",
          gap: 1,
          minHeight: layout.appBarHeight,
          px: { xs: 0.75, sm: 1.5 },
          pt: isPhone ? "env(safe-area-inset-top)" : 0,
          bgcolor: "background.paper",
          borderBottom: 1,
          borderColor: "divider",
        }}
      >
        <IconButton aria-label={t("back")} onClick={closeDocument}>
          <MaterialSymbol icon="arrow_back" size={iconSize.lg - 2} />
        </IconButton>
        {props.kind === "loading" && <Skeleton width={220} height={28} />}
      </Box>
      <Box sx={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
        {props.kind === "loading" && <PreviewSkeleton />}
        {props.kind === "notFound" && (
          <EmptyState
            icon="search_off"
            title={t("notFound.title")}
            hint={t("notFound.hint")}
            action={back}
          />
        )}
        {props.kind === "error" && (
          <ErrorState error={props.error} onRetry={props.onRetry} action={back} />
        )}
      </Box>
    </Box>
  );
}
