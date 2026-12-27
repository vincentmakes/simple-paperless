import Button from "@mui/material/Button";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router";
import EmptyState from "@/components/EmptyState";
import MaterialSymbol from "@/components/MaterialSymbol";
import PageBody from "@/components/PageBody";
import PageHeader from "@/components/PageHeader";
import { useDocumentNavigation } from "@/features/documents/useDocumentNavigation";
import { usePageTitle } from "@/hooks/usePageTitle";
import { iconSize } from "@/theme";

export default function DocumentDetailPage() {
  const { t } = useTranslation();
  const { id } = useParams();
  const { closeDocument } = useDocumentNavigation();
  const title = `#${id}`;
  usePageTitle(title);
  return (
    <PageBody>
      <PageHeader
        title={title}
        showTitleOnPhone
        actions={
          <Button
            onClick={closeDocument}
            startIcon={<MaterialSymbol icon="arrow_back" size={iconSize.sm} />}
          >
            {t("actions.back")}
          </Button>
        }
      />
      <EmptyState icon="article" title={t("comingSoon.title")} hint={t("comingSoon.hint")} />
    </PageBody>
  );
}
