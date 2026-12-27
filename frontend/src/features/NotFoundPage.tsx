import Button from "@mui/material/Button";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import EmptyState from "@/components/EmptyState";
import PageBody from "@/components/PageBody";
import { usePageTitle } from "@/hooks/usePageTitle";

export default function NotFoundPage() {
  const { t } = useTranslation();
  usePageTitle(t("notFound.title"));
  return (
    <PageBody>
      <EmptyState
        icon="search_off"
        title={t("notFound.title")}
        hint={t("notFound.hint")}
        action={
          <Button variant="outlined" component={Link} to="/documents">
            {t("notFound.action")}
          </Button>
        }
      />
    </PageBody>
  );
}
