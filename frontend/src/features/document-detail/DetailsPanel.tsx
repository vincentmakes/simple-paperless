import Box from "@mui/material/Box";
import Divider from "@mui/material/Divider";
import Typography from "@mui/material/Typography";
import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { formatDateTime } from "@/lib/dates";
import { radius } from "@/theme";
import type { DocumentDetail, DocumentNote } from "@/types";
import DetailsForm from "./DetailsForm";
import { FileFacts, ReadOnlyDetails } from "./Facts";
import type { DocumentForm } from "./useDocumentForm";

function Section({ heading, children }: { heading: string; children: ReactNode }) {
  const id = useId();
  return (
    <Box component="section" aria-labelledby={id}>
      <Divider sx={{ my: 2.5 }} />
      <Typography id={id} variant="subtitle2" component="h2" sx={{ mb: 0.75 }}>
        {heading}
      </Typography>
      {children}
    </Box>
  );
}

function Note({ note }: { note: DocumentNote }) {
  return (
    <Box
      component="li"
      sx={{ p: 1.5, bgcolor: "action.hover", borderRadius: `${radius.control}px` }}
    >
      <Typography variant="body2" sx={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
        {note.note}
      </Typography>
      <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 0.5 }}>
        {[note.user, formatDateTime(note.created)].filter(Boolean).join(" · ")}
      </Typography>
    </Box>
  );
}

interface Props {
  document: DocumentDetail;
  /** `null` for someone who may not change the document. */
  form: DocumentForm | null;
}

export default function DetailsPanel({ document, form }: Props) {
  const { t } = useTranslation("detail");
  return (
    <Box sx={{ p: { xs: 2, sm: 2.5 } }}>
      {form ? <DetailsForm form={form} /> : <ReadOnlyDetails document={document} />}
      <Section heading={t("facts.heading")}>
        <FileFacts document={document} />
      </Section>
      {document.notes.length > 0 && (
        <Section heading={t("notes.heading")}>
          <Box component="ul" sx={{ listStyle: "none", m: 0, p: 0, display: "grid", gap: 1, mt: 1 }}>
            {document.notes.map((note) => (
              <Note key={note.id} note={note} />
            ))}
          </Box>
        </Section>
      )}
    </Box>
  );
}
