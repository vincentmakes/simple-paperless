import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import ListItemIcon from "@mui/material/ListItemIcon";
import ListItemText from "@mui/material/ListItemText";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import MaterialSymbol, { type IconName } from "@/components/MaterialSymbol";
import { useBootstrap } from "@/hooks/useAuth";
import { useReferenceData, useReferenceName } from "@/hooks/useReferenceData";
import { formatDate } from "@/lib/dates";
import { documentFileUrl } from "@/lib/documentFileUrl";
import { iconSize, layout } from "@/theme";
import type { DocumentDetail } from "@/types";

interface HeaderProps {
  document: DocumentDetail;
  compact: boolean;
  onBack: () => void;
  /** Left out for someone who may not delete the document. */
  onDelete?: () => void;
}

interface LinkItem {
  key: string;
  icon: IconName;
  label: string;
  href: string;
  external?: boolean;
}

const linkProps = ({ href, external }: LinkItem) => ({
  component: "a" as const,
  href,
  // `download` keeps the app in place, whatever the server answers.
  ...(external ? { target: "_blank", rel: "noopener noreferrer" } : { download: "" }),
});

/** The document's own bar: back, what it is, and what can be done with it. */
export default function DocumentHeader({ document, compact, onBack, onDelete }: HeaderProps) {
  const { t } = useTranslation("detail");
  const { paperless } = useBootstrap();
  const { statusOf } = useReferenceData();
  const nameOf = useReferenceName();
  const file = documentFileUrl(document, "download");
  const hasOriginal = document.archived_file_name !== null;

  const downloads: LinkItem[] = hasOriginal
    ? [
        {
          key: "archived",
          icon: "picture_as_pdf",
          label: compact ? t("actions.downloadArchivedLong") : t("actions.downloadArchived"),
          href: file,
        },
        {
          key: "original",
          icon: "draft",
          label: compact ? t("actions.downloadOriginalLong") : t("actions.downloadOriginal"),
          href: documentFileUrl(document, "download", { original: true }),
        },
      ]
    : [{ key: "file", icon: "download", label: t("actions.download"), href: file }];
  const paperlessLink: LinkItem = {
    key: "paperless",
    icon: "open_in_new",
    label: t("actions.openInPaperless"),
    href: `${paperless.url.replace(/\/+$/, "")}/documents/${document.id}/details`,
    external: true,
  };

  const { correspondent } = document;
  const waiting = correspondent !== null && statusOf("correspondents", correspondent) === "pending";
  const subtitle = [
    waiting ? null : nameOf("correspondents", correspondent),
    formatDate(document.created),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <Box
      component="header"
      sx={{
        flexShrink: 0,
        display: "flex",
        alignItems: "center",
        gap: { xs: 0.5, sm: 1 },
        minHeight: layout.appBarHeight,
        px: { xs: 0.75, sm: 1.5 },
        py: 0.75,
        pt: compact ? "calc(6px + env(safe-area-inset-top))" : 0.75,
        bgcolor: "background.paper",
        borderBottom: 1,
        borderColor: "divider",
      }}
    >
      <Tooltip title={t("back")}>
        <IconButton aria-label={t("back")} onClick={onBack}>
          <MaterialSymbol icon="arrow_back" size={iconSize.lg - 2} />
        </IconButton>
      </Tooltip>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography
          variant="h6"
          component="h1"
          title={document.title}
          sx={{
            display: "-webkit-box",
            overflow: "hidden",
            overflowWrap: "anywhere",
            WebkitBoxOrient: "vertical",
            // Titles often differ at their end only, so a phone shows two lines.
            WebkitLineClamp: compact ? 2 : 1,
            fontSize: compact ? "1rem" : undefined,
            lineHeight: 1.3,
          }}
        >
          {document.title}
        </Typography>
        {subtitle && (
          <Typography variant="caption" color="text.secondary" component="p" noWrap>
            {subtitle}
          </Typography>
        )}
      </Box>
      {compact ? (
        <ActionMenu
          trigger="more"
          items={[...downloads, paperlessLink]}
          onDelete={onDelete}
        />
      ) : (
        <>
          <ActionMenu trigger="download" items={downloads} />
          <Tooltip title={paperlessLink.label}>
            <IconButton
              aria-label={paperlessLink.label}
              {...linkProps(paperlessLink)}
              sx={{ color: "text.secondary" }}
            >
              <MaterialSymbol icon="open_in_new" size={iconSize.md} />
            </IconButton>
          </Tooltip>
          {onDelete && (
            <Tooltip title={t("actions.delete")}>
              <IconButton
                aria-label={t("actions.delete")}
                onClick={onDelete}
                sx={{ color: "text.secondary", "&:hover": { color: "error.main" } }}
              >
                <MaterialSymbol icon="delete" size={iconSize.md} />
              </IconButton>
            </Tooltip>
          )}
        </>
      )}
    </Box>
  );
}

function ActionMenu({
  trigger,
  items,
  onDelete,
}: {
  trigger: "more" | "download";
  items: LinkItem[];
  onDelete?: () => void;
}) {
  const { t } = useTranslation("detail");
  const id = useId();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const close = () => setAnchor(null);
  const popup = {
    "aria-haspopup": "menu" as const,
    "aria-expanded": anchor !== null,
    "aria-controls": anchor ? id : undefined,
    onClick: (event: { currentTarget: HTMLElement }) => setAnchor(event.currentTarget),
  };
  const icon = <MaterialSymbol icon="download" size={iconSize.sm} />;

  if (trigger === "download" && items.length === 1) {
    return (
      <Button variant="outlined" startIcon={icon} {...linkProps(items[0])}>
        {t("actions.download")}
      </Button>
    );
  }
  return (
    <>
      {trigger === "download" ? (
        <Button
          variant="outlined"
          startIcon={icon}
          endIcon={<MaterialSymbol icon="keyboard_arrow_down" size={iconSize.sm} />}
          {...popup}
        >
          {t("actions.download")}
        </Button>
      ) : (
        <IconButton aria-label={t("actions.more")} {...popup}>
          <MaterialSymbol icon="more_vert" size={iconSize.lg - 2} />
        </IconButton>
      )}
      <Menu
        id={id}
        anchorEl={anchor}
        open={anchor !== null}
        onClose={close}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
      >
        {items.map((item) => (
          <MenuItem key={item.key} {...linkProps(item)} onClick={close}>
            <ListItemIcon>
              <MaterialSymbol icon={item.icon} size={iconSize.md} />
            </ListItemIcon>
            <ListItemText>{item.label}</ListItemText>
          </MenuItem>
        ))}
        {onDelete && (
          <MenuItem
            onClick={() => {
              close();
              onDelete();
            }}
            sx={{ color: "error.main" }}
          >
            <ListItemIcon sx={{ color: "inherit" }}>
              <MaterialSymbol icon="delete" size={iconSize.md} />
            </ListItemIcon>
            <ListItemText>{t("actions.delete")}</ListItemText>
          </MenuItem>
        )}
      </Menu>
    </>
  );
}
