import Box from "@mui/material/Box";
import TextField from "@mui/material/TextField";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import EntityPicker from "@/components/EntityPicker";
import { useAuth } from "@/hooks/useAuth";
import { Announced } from "./FieldError";
import type { QuickEdit } from "./useQuickEdit";

/** Correspondent, type, storage path and date, two in a row. Each is saved as it is changed. */
export default function PreviewFields({ edit }: { edit: QuickEdit }) {
  const { t } = useTranslation("detail");
  const { can } = useAuth();
  const { document, errors, set } = edit;
  return (
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)",
        alignItems: "start",
        columnGap: 1.5,
        rowGap: 1.75,
      }}
    >
      <EntityPicker
        size="small"
        kind="correspondents"
        label={t("form.correspondent")}
        emptyIsNone={false}
        value={document.correspondent}
        onChange={(id) => set("correspondent", id)}
        error={Boolean(errors.correspondent)}
        helperText={errors.correspondent && <Announced>{errors.correspondent}</Announced>}
      />
      <EntityPicker
        size="small"
        kind="documentTypes"
        label={t("form.documentType")}
        emptyIsNone={false}
        value={document.document_type}
        onChange={(id) => set("document_type", id)}
        error={Boolean(errors.document_type)}
        helperText={errors.document_type && <Announced>{errors.document_type}</Announced>}
      />
      {can("view_storagepath") && (
        <EntityPicker
          size="small"
          kind="storagePaths"
          label={t("form.storagePath")}
          emptyIsNone={false}
          value={document.storage_path}
          onChange={(id) => set("storage_path", id)}
          error={Boolean(errors.storage_path)}
          helperText={errors.storage_path && <Announced>{errors.storage_path}</Announced>}
        />
      )}
      <DateCreated edit={edit} />
    </Box>
  );
}

/**
 * A date picked from the calendar is saved at once. One that is typed is complete only when
 * the user leaves the field or presses Enter: on the way to 2026, the year is 2, 20 and 202.
 */
function DateCreated({ edit }: { edit: QuickEdit }) {
  const { t } = useTranslation("detail");
  const [draft, setDraft] = useState<string | null>(null);
  const typing = useRef(false);
  const error = edit.errors.created;

  const save = (value: string | null) => {
    typing.current = false;
    if (value !== null && edit.set("created", value)) setDraft(null);
  };
  return (
    <TextField
      size="small"
      type="date"
      label={t("form.created")}
      value={draft ?? edit.document.created}
      onPointerDown={() => {
        typing.current = false;
      }}
      onKeyDown={(event) => {
        const { key } = event;
        if (key === "Enter") save(draft);
        else if (key === "Escape") {
          event.preventDefault();
          setDraft(null);
          edit.clearError("created");
        } else if (key !== "Tab") typing.current = true;
      }}
      onChange={({ target }) => {
        setDraft(target.value);
        if (!typing.current) save(target.value);
      }}
      onBlur={() => save(draft)}
      error={Boolean(error)}
      helperText={error && <Announced>{error}</Announced>}
    />
  );
}
