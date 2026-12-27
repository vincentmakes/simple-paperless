import { useTranslation } from "react-i18next";
import EmptyState from "@/components/EmptyState";
import PageBody from "@/components/PageBody";
import PageHeader from "@/components/PageHeader";
import { usePageTitle } from "@/hooks/usePageTitle";

export default function ManagePage() {
  const { t } = useTranslation();
  usePageTitle(t("nav.manage"));
  return (
    <PageBody>
      <PageHeader title={t("nav.manage")} />
      <EmptyState icon="sell" title={t("comingSoon.title")} hint={t("comingSoon.hint")} />
    </PageBody>
  );
}
