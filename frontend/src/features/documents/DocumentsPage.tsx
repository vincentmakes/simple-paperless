import { useTranslation } from "react-i18next";
import EmptyState from "@/components/EmptyState";
import PageBody from "@/components/PageBody";
import PageHeader from "@/components/PageHeader";

export default function DocumentsPage() {
  const { t } = useTranslation();
  return (
    <PageBody>
      <PageHeader title={t("nav.documents")} />
      <EmptyState icon="description" title={t("comingSoon.title")} hint={t("comingSoon.hint")} />
    </PageBody>
  );
}
