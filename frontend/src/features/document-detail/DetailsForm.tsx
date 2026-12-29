import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import { useTranslation } from "react-i18next";
import EntityPicker from "@/components/EntityPicker";
import TagPicker from "@/components/TagPicker";
import { useAuth } from "@/hooks/useAuth";
import { useIsPhone } from "@/hooks/useViewport";
import type { DocumentForm } from "./useDocumentForm";

/** The editable part of the details. Enter in a field saves. */
export default function DetailsForm({ form }: { form: DocumentForm }) {
  const { t } = useTranslation("detail");
  const { can } = useAuth();
  const { values, errors, set } = form;
  const saving = form.saving !== null;
  // Fingers get the taller fields.
  const size = useIsPhone() ? "medium" : "small";
  return (
    <Stack
      component="form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void form.save();
      }}
      spacing={2.5}
    >
      <TextField
        size={size}
        label={t("form.title")}
        value={values.title}
        onChange={(event) => set("title", event.target.value.replace(/\s*\n\s*/g, " "))}
        // A long title wraps instead of hiding its end; Enter still saves.
        multiline
        maxRows={4}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          void form.save();
        }}
        disabled={saving}
        error={Boolean(errors.title)}
        helperText={errors.title}
      />
      <EntityPicker
        size={size}
        kind="correspondents"
        label={t("form.correspondent")}
        value={values.correspondent}
        onChange={(id) => set("correspondent", id)}
        disabled={saving}
        error={Boolean(errors.correspondent)}
        helperText={errors.correspondent}
      />
      <EntityPicker
        size={size}
        kind="documentTypes"
        label={t("form.documentType")}
        value={values.document_type}
        onChange={(id) => set("document_type", id)}
        disabled={saving}
        error={Boolean(errors.document_type)}
        helperText={errors.document_type}
      />
      {can("view_storagepath") && (
        <EntityPicker
          size={size}
          kind="storagePaths"
          label={t("form.storagePath")}
          value={values.storage_path}
          onChange={(id) => set("storage_path", id)}
          disabled={saving}
          error={Boolean(errors.storage_path)}
          helperText={errors.storage_path ?? t("form.storagePathHint")}
        />
      )}
      <TagPicker
        size={size}
        label={t("form.tags")}
        value={values.tags}
        onChange={(ids) => set("tags", ids)}
        disabled={saving}
        error={Boolean(errors.tags)}
        helperText={errors.tags}
      />
      <TextField
        size={size}
        label={t("form.created")}
        type="date"
        value={values.created}
        onChange={(event) => set("created", event.target.value)}
        disabled={saving}
        error={Boolean(errors.created)}
        helperText={errors.created}
      />
      <TextField
        size={size}
        label={t("form.asn")}
        value={values.archive_serial_number}
        onChange={(event) => set("archive_serial_number", event.target.value)}
        disabled={saving}
        error={Boolean(errors.archive_serial_number)}
        helperText={errors.archive_serial_number ?? t("form.asnHint")}
        slotProps={{ htmlInput: { inputMode: "numeric", autoComplete: "off" } }}
      />
      {/* The visible Save button sits outside the form. */}
      <button type="submit" hidden />
    </Stack>
  );
}
