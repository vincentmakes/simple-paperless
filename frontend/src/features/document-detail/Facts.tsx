import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { Fragment, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import TagChips from "@/components/TagChips";
import { useAuth } from "@/hooks/useAuth";
import { useReferenceName } from "@/hooks/useReferenceData";
import { formatDate, formatDateTime } from "@/lib/dates";
import type { DocumentDetail } from "@/types";
import { fileTypeName } from "./fileType";

function Fact({ label, children }: { label: string; children: ReactNode }) {
  const { t } = useTranslation("detail");
  const empty = children === null || children === undefined || children === "";
  return (
    <Box sx={{ display: "grid", gridTemplateColumns: "minmax(96px, 34%) 1fr", gap: 1.5, py: 0.875 }}>
      <Typography component="dt" variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography
        component="dd"
        variant="body2"
        sx={{ m: 0, minWidth: 0, overflowWrap: "anywhere", ...(empty && { color: "text.secondary" }) }}
      >
        {empty ? t("facts.empty") : children}
      </Typography>
    </Box>
  );
}

/** A file name that wraps after its separators rather than in the middle of a word. */
function FileName({ name }: { name: string }) {
  return name.split(/(?<=[-_.])/).map((part, i) => (
    <Fragment key={i}>
      {i > 0 && <wbr />}
      {part}
    </Fragment>
  ));
}

/** The document's details for someone who may not change them. */
export function ReadOnlyDetails({ document }: { document: DocumentDetail }) {
  const { t } = useTranslation("detail");
  const { can } = useAuth();
  const nameOf = useReferenceName();
  return (
    <Box component="dl" sx={{ m: 0 }}>
      <Fact label={t("form.title")}>{document.title}</Fact>
      <Fact label={t("form.correspondent")}>{nameOf("correspondents", document.correspondent)}</Fact>
      <Fact label={t("form.documentType")}>{nameOf("documentTypes", document.document_type)}</Fact>
      {can("view_storagepath") && (
        <Fact label={t("form.storagePath")}>{nameOf("storagePaths", document.storage_path)}</Fact>
      )}
      <Fact label={t("form.tags")}>
        {document.tags.length > 0 ? <TagChips tagIds={document.tags} wrap /> : null}
      </Fact>
      <Fact label={t("form.created")}>{formatDate(document.created)}</Fact>
      <Fact label={t("form.asn")}>{document.archive_serial_number}</Fact>
    </Box>
  );
}

/** What Paperless-ngx knows about the file itself. */
export function FileFacts({ document }: { document: DocumentDetail }) {
  const { t } = useTranslation("detail");
  const type = fileTypeName(document.mime_type);
  const typeText = !type
    ? document.mime_type
    : {
        pdf: () => t("fileTypes.pdf"),
        text: () => t("fileTypes.text"),
        office: () => t("fileTypes.office"),
        email: () => t("fileTypes.email"),
        image: () => t("fileTypes.image", { format: "format" in type ? type.format : "" }),
      }[type.kind]();
  return (
    <Box component="dl" sx={{ m: 0 }}>
      <Fact label={t("facts.added")}>{formatDateTime(document.added)}</Fact>
      <Fact label={t("facts.modified")}>{formatDateTime(document.modified)}</Fact>
      {document.original_file_name && (
        <Fact label={t("facts.fileName")}>
          <FileName name={document.original_file_name} />
        </Fact>
      )}
      {typeText && <Fact label={t("facts.fileType")}>{typeText}</Fact>}
      {document.page_count !== null && (
        <Fact label={t("facts.pages")}>{document.page_count}</Fact>
      )}
    </Box>
  );
}
