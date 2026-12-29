import Box from "@mui/material/Box";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useNavigate, useParams } from "react-router";
import EmptyState from "@/components/EmptyState";
import PageBody from "@/components/PageBody";
import PageHeader from "@/components/PageHeader";
import PullToRefresh from "@/components/PullToRefresh";
import { useAuth } from "@/hooks/useAuth";
import { useNotify } from "@/hooks/useNotify";
import { usePageTitle } from "@/hooks/usePageTitle";
import { REFERENCE_PERMISSION_OBJECT, useReferenceData } from "@/hooks/useReferenceData";
import { useIsPhone } from "@/hooks/useViewport";
import type { ReferenceKind } from "@/types";
import { KINDS } from "./kinds";
import ReferenceSection from "./ReferenceSection";

/** Reading width of the lists: wider, and a name is far from its numbers. */
const LIST_MAX_WIDTH = 960;

export default function ManagePage() {
  const { t } = useTranslation("manage");
  const { can, sessionSignal } = useAuth();
  const notify = useNotify();
  const { refresh } = useReferenceData();
  const isPhone = useIsPhone();
  const { tab } = useParams();
  const navigate = useNavigate();
  const id = useId();
  usePageTitle(t("common:nav.manage"));

  const visible = KINDS.filter(({ kind }) => can(`view_${REFERENCE_PERMISSION_OBJECT[kind]}`));
  const current = visible.find(({ slug }) => slug === tab);
  if (!current && visible.length > 0) return <Navigate to={`/manage/${visible[0].slug}`} replace />;

  const labels = {
    tags: t("tabs.tags"),
    correspondents: t("tabs.correspondents"),
    documentTypes: t("tabs.documentTypes"),
    storagePaths: t("tabs.storagePaths"),
  };
  // The list that is shown stays, so a refresh that failed has to say so: the mark only ends.
  const pulled = async (kind: ReferenceKind) => {
    const error = await refresh(kind);
    // Not to whoever signs in next.
    if (error && !sessionSignal.aborted) notify.apiError(error);
  };
  return (
    // The page scrolls inside, so that what is drawn over its top edge stays there.
    <Box sx={{ position: "relative", height: "100%" }}>
      {current && <PullToRefresh onRefresh={() => pulled(current.kind)} />}
      <PageBody maxWidth={LIST_MAX_WIDTH}>
        <PageHeader title={t("common:nav.manage")} />
        {current ? (
          <>
            <Tabs
              value={current.slug}
              onChange={(_, slug: string) => void navigate(`/manage/${slug}`, { replace: true })}
              variant={isPhone ? "scrollable" : "standard"}
              scrollButtons={false}
              aria-label={t("tabs.label")}
              sx={{
                flexShrink: 0,
                mb: { xs: 2, sm: 2.5 },
                borderBottom: 1,
                borderColor: "divider",
                // Three tabs fit side by side from 360px on; the fourth is cut off, so that
                // it is seen that they scroll.
                "& .MuiTab-root": { minWidth: { xs: 0, sm: 90 }, px: { xs: 1.5, sm: 2 } },
              }}
            >
              {visible.map(({ kind, slug }) => (
                <Tab
                  key={slug}
                  value={slug}
                  label={labels[kind]}
                  id={`${id}-tab-${slug}`}
                  aria-controls={slug === current.slug ? `${id}-panel` : undefined}
                />
              ))}
            </Tabs>
            <Box
              role="tabpanel"
              id={`${id}-panel`}
              aria-labelledby={`${id}-tab-${current.slug}`}
              sx={{ flex: 1, display: "flex", flexDirection: "column" }}
            >
              <ReferenceSection key={current.kind} kind={current.kind} />
            </Box>
          </>
        ) : (
          <EmptyState icon="sell" title={t("noAccess.title")} hint={t("noAccess.hint")} />
        )}
      </PageBody>
    </Box>
  );
}
