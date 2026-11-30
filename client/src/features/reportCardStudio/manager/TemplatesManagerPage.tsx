/**
 * Templates manager (plan Phase 8): every report card template of the
 * school with a live thumbnail, status, the programmes using it and who
 * edited it; new from a ready-made card, duplicate, archive / restore,
 * version history, where used, and the programme coverage board.
 *
 * Navigation with the Studio stays conflict-free: the Studio saves before
 * it leaves (goTemplates), the manager shows while those last saves land
 * and reloads when they do, and it refuses to restore over a template that
 * still has unsaved Studio edits.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, Plus, Settings2 } from "lucide-react";
import { EmptyState } from "../../../components/ui/EmptyState";
import { useTheme } from "../../../contexts/ThemeContext";
import { toStudioError } from "../api/errors";
import { useDelayedFlag } from "../hooks/useDelayedFlag";
import { WhatsNewButton } from "../telemetry";
import { managerCardActions, managerSections, type ManagerContext } from "../shell/managerRegistry";
import { useStudio } from "../store/hooks";
import { hasUnsaved, overallSave } from "../store/selectors";
import StudioStyles from "../ui/StudioStyles";
import InfoTip from "../ui/InfoTip";
import { ManagerSkeleton } from "../ui/skeletons";
import { Btn, Toggle } from "../ui/controls";
import { StudioToaster, notify } from "../ui/notify";
import { managerApi } from "./api";
import { useDirectory } from "./directory";
import CoverageBoard from "./CoverageBoard";
import NewCardDialog from "./NewCardDialog";
import LibraryItemDialog from "./LibraryItemDialog";
import { loadStartFlags } from "../reference/useStudioFlags";
import TemplateCard from "./TemplateCard";
import { OWN_PREFIX, TEMPLATES_PATH, ThumbBrandContext, asSummary, studioPath, type ThumbBrand } from "./helpers";
import { ManagerOverlays } from "./overlays";
import type { ManagerTemplate } from "./types";
import { MANAGER_STRINGS as M } from "./strings";


const ARCHIVED_KEY = "rcs.manager.showArchived";
const readArchived = () => {
  try {
    return localStorage.getItem(ARCHIVED_KEY) === "1";
  } catch {
    return false;
  }
};
const writeArchived = (on: boolean) => {
  try {
    localStorage.setItem(ARCHIVED_KEY, on ? "1" : "0");
  } catch {
    /* per-viewer convenience only */
  }
};

export interface TemplatesManagerPageProps {
  /** Rights from the Studio flags; loaded here when not given. */
  canManage?: boolean;
  oldSettingsHref?: string;
}

/** Watches the Studio's last saves after leaving it; reloads the list when they land. */
function useStudioSaves(reload: () => void) {
  const templateId = useStudio((s) => s.templateId);
  const unsaved = useStudio((s) => hasUnsaved(s));
  const status = useStudio((s) => overallSave(s).status);
  const name = useStudio((s) => s.doc?.name ?? null);
  const was = useRef(unsaved);
  useEffect(() => {
    if (was.current && !unsaved && templateId != null) {
      reload();
      notify.info(M.savedLast, { id: "rcs-manager-saved" });
    }
    was.current = unsaved;
  }, [unsaved, templateId, reload]);
  return { templateId, unsaved, status, name };
}

export default function TemplatesManagerPage({ canManage: canManageProp, oldSettingsHref = `${TEMPLATES_PATH}?view=old` }: TemplatesManagerPageProps) {
  const { theme } = useTheme();
  const navigate = useNavigate();
  const [canManage, setCanManage] = useState<boolean>(!!canManageProp);
  const [templates, setTemplates] = useState<ManagerTemplate[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(readArchived);
  const [creating, setCreating] = useState(false);
  const [canManageLibrary, setCanManageLibrary] = useState(false);
  const [publishing, setPublishing] = useState<ManagerTemplate | null>(null);
  const [brand, setBrand] = useState<ThumbBrand | null>(null);
  const [brandFailed, setBrandFailed] = useState(false);
  const [tick, setTick] = useState(0);
  const showSkeleton = useDelayedFlag(loading && !templates);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  const ctx = useMemo<ManagerContext>(() => ({ reload, canManage }), [reload, canManage]);
  const extra = managerCardActions.useItems().filter((a) => !a.id.startsWith(OWN_PREFIX));
  const sections = managerSections.useItems().filter((s) => !s.id.startsWith(OWN_PREFIX));
  const { state: dirState } = useDirectory();
  const dir = dirState.status === "ready" ? dirState.data : null;
  const studio = useStudioSaves(reload);

  useEffect(() => {
    if (canManageProp !== undefined) {
      setCanManage(canManageProp);
      return;
    }
    let live = true;
    managerApi
      .flags()
      .then((f) => live && setCanManage(!!f.can_manage))
      .catch(() => live && setCanManage(false));
    return () => {
      live = false;
    };
  }, [canManageProp]);

  useEffect(() => {
    let live = true;
    void loadStartFlags().then((f) => live && setCanManageLibrary(f.canManageLibrary));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    let live = true;
    managerApi
      .brand()
      .then((b) => live && setBrand(b))
      .catch(() => live && setBrandFailed(true));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError(null);
    managerApi
      .list({ archived: showArchived })
      .then((list) => live && setTemplates(list))
      .catch((e) => {
        if (!live) return;
        const err = toStudioError(e);
        setError(err.message);
        notify.error(M.loadError, { detail: err.message, actionLabel: M.errors.retry, onAction: reload, id: "rcs-manager-load" });
      })
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [tick, reload, showArchived]);

  const restoreGuard = useCallback((id: number) => (studio.templateId === id && studio.unsaved ? M.unsavedElsewhere : null), [studio.templateId, studio.unsaved]);
  const open = useCallback((t: ManagerTemplate) => navigate(studioPath(t.id)), [navigate]);
  const toggleArchived = (on: boolean) => {
    setShowArchived(on);
    writeArchived(on);
  };

  const visible = useMemo(() => templates ?? [], [templates]);
  const summaries = useMemo(() => visible.map(asSummary), [visible]);
  const savingLast = studio.unsaved && (studio.status === "saving" || studio.status === "retrying");
  const stuckLast = studio.unsaved && (studio.status === "error" || studio.status === "offline" || studio.status === "conflict");

  return (
    <div className={`rcs-root rounded-3xl${theme === "dark" ? " rcs-dark" : ""}`} style={{ background: "transparent" }}>
      <StudioStyles />
      <ThumbBrandContext.Provider value={brand}>
        <div className="grid gap-4" aria-busy={loading}>
          <header className="rcs-row items-end justify-between gap-3">
            <div className="grid gap-1">
              <Link to="/report-cards" className="rcs-btn sm ghost mb-1 w-fit no-underline" aria-label={M.backToReportCards}>
                <ArrowLeft size={15} aria-hidden="true" /> {M.reportCards}
              </Link>
              <span className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-text)]">{M.eyebrow}</span>
              <h1 className="flex items-center gap-2 text-xl font-semibold">
                {M.title} <InfoTip term="draft_live" />
              </h1>
              <p className="rcs-hint max-w-2xl">{M.subtitle}</p>
            </div>
            <div className="rcs-row">
              <Toggle id="rcs-show-archived" label={M.showArchived} checked={showArchived} onChange={toggleArchived} />
              <WhatsNewButton />
              <Link to={oldSettingsHref} className="rcs-btn ghost no-underline">
                <Settings2 size={14} aria-hidden="true" /> {M.oldSettings}
              </Link>
              {canManage ? (
                <Btn variant="pri" onClick={() => setCreating(true)}>
                  <Plus size={14} aria-hidden="true" /> {M.newCard}
                </Btn>
              ) : null}
            </div>
          </header>

          {savingLast ? (
            <p className="rcs-notice !m-0" role="status" aria-live="polite">
              <span className="rcs-dot spin" aria-hidden="true" /> {M.savingLast}
            </p>
          ) : stuckLast && studio.templateId != null ? (
            <p className="rcs-notice warn !m-0" role="alert">
              {M.unsavedElsewhere}
              <Btn size="sm" onClick={() => navigate(studioPath(studio.templateId!))}>
                {M.card.open}
              </Btn>
            </p>
          ) : null}
          {brandFailed ? <p className="rcs-hint">{M.brandFailed}</p> : null}

          {showSkeleton ? (
            <ManagerSkeleton />
          ) : error && !templates ? (
            <EmptyState title={M.loadError} description={error} action={<Btn variant="pri" onClick={reload}>{M.errors.retry}</Btn>} />
          ) : templates && !templates.length ? (
            <EmptyState
              title={M.empty}
              description={showArchived ? M.emptyHint : `${M.emptyHint} ${M.archivedHint}`}
              action={canManage ? <Btn variant="pri" onClick={() => setCreating(true)}>{M.newCard}</Btn> : undefined}
            />
          ) : templates ? (
            <div className="rcs-mgrid">
              {visible.map((t, i) => (
                <TemplateCard
                  key={t.id}
                  t={t}
                  index={i}
                  templates={visible}
                  dir={dir}
                  ctx={ctx}
                  extra={extra}
                  onOpen={open}
                  restoreGuard={restoreGuard}
                  onPublishLibrary={canManageLibrary ? setPublishing : undefined}
                  onChanged={(next) => setTemplates((list) => (list || []).flatMap((x) => (x.id === t.id ? (next ? [next] : []) : [x])))}
                />
              ))}
              {canManage ? (
                <button type="button" className="rcs-tcard new" onClick={() => setCreating(true)}>
                  <div>
                    <Plus size={28} className="mx-auto" aria-hidden="true" />
                    <b className="block">{M.newCard}</b>
                    <span className="rcs-hint">{M.newCardHint}</span>
                  </div>
                </button>
              ) : null}
            </div>
          ) : (
            <div style={{ minHeight: 320 }} />
          )}

          {templates ? <CoverageBoard templates={visible} canManage={canManage} onChanged={reload} /> : null}

          {templates
            ? sections.map((s) => (
                <s.Component key={s.id} templates={summaries} ctx={ctx} />
              ))
            : null}
        </div>
        {creating ? (
          <NewCardDialog
            templates={visible}
            dir={dir}
            onClose={() => setCreating(false)}
            onCreated={(d) => {
              setCreating(false);
              navigate(studioPath(d.id));
            }}
          />
        ) : null}
        {publishing ? <LibraryItemDialog mode={{ kind: "publish", template: publishing }} onClose={() => setPublishing(null)} onDone={() => setPublishing(null)} /> : null}
        <ManagerOverlays />
      </ThumbBrandContext.Provider>
      <StudioToaster />
    </div>
  );
}
