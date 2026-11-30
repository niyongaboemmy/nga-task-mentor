/**
 * Route /report-cards/templates/:id: opens a template in the Studio. Shows
 * the shell skeleton while loading (no flash under 150 ms), an inline error
 * with Retry when it cannot load, and the old settings page link when the
 * Studio is off for this school.
 */
import { useEffect } from "react";
import { Link, useParams } from "react-router-dom";
import { useTheme } from "../../../contexts/ThemeContext";
import { useStudio, useStudioDispatch } from "../store/hooks";
import { loadTemplate } from "../store/thunks";
import { studioActions } from "../store/studioSlice";
import { useDelayedFlag } from "../hooks/useDelayedFlag";
import { useStudioStatus } from "../hooks/useStudioStatus";
import StudioShell from "./StudioShell";
import StudioStyles from "../ui/StudioStyles";
import { ShellSkeleton } from "../ui/skeletons";
import { Btn } from "../ui/controls";
import { StudioToaster, notify } from "../ui/notify";
import { STUDIO_STRINGS as T } from "../ui/strings";

const TEMPLATES = "/report-cards/templates";

function Frame({ children }: { children: React.ReactNode }) {
  const { theme } = useTheme();
  return (
    <div className={`rcs-root${theme === "dark" ? " rcs-dark" : ""}`}>
      <StudioStyles />
      {children}
      {/* The shell mounts its own toaster; toasts carried from the New card dialog wait for that one. */}
      <StudioToaster carry={false} />
    </div>
  );
}

function Message({ title, text, children }: { title: string; text?: string; children?: React.ReactNode }) {
  return (
    <div className="rcs-app" style={{ gridTemplateAreas: "none", gridTemplateColumns: "1fr", gridTemplateRows: "1fr", placeItems: "center" }}>
      <div className="rcs-pane max-w-md p-6 text-center" role="alert">
        <h1 className="text-lg font-semibold">{title}</h1>
        {text ? <p className="rcs-hint mt-1">{text}</p> : null}
        <div className="rcs-row mt-4 justify-center">{children}</div>
      </div>
    </div>
  );
}

export default function StudioPage() {
  const { id } = useParams();
  const templateId = Number(id);
  const dispatch = useStudioDispatch();
  const { status, loading: statusLoading } = useStudioStatus();
  const load = useStudio((s) => s.load);
  const loadedId = useStudio((s) => s.templateId);
  const enabled = !!status?.enabled;
  const valid = Number.isInteger(templateId) && templateId > 0;

  useEffect(() => {
    if (!enabled || !valid) return;
    void dispatch(loadTemplate(templateId)).then((ok) => {
      if (!ok) notify.error(T.errors.loadTemplate, { actionLabel: T.errors.retry, onAction: () => void dispatch(loadTemplate(templateId)) });
    });
  }, [dispatch, enabled, valid, templateId]);

  // View-only users (REPORT_CARDS_APPROVE without the manage permission) open the Studio read-only
  // from the start, so no edit is ever accepted locally and then refused by the server.
  const canManage = status?.can_manage;
  useEffect(() => {
    if (load.status !== "ready" || loadedId !== templateId || canManage === undefined) return;
    dispatch(studioActions.readOnlySet(!canManage));
  }, [dispatch, canManage, load.status, loadedId, templateId]);

  const busy = statusLoading || (enabled && valid && (load.status === "loading" || load.status === "idle" || loadedId !== templateId));
  const showSkeleton = useDelayedFlag(busy);

  if (!statusLoading && !enabled)
    return (
      <Frame>
        <Message title={T.errors.disabled}>
          <Link to={TEMPLATES} className="rcs-btn pri no-underline">
            {T.oldSettings}
          </Link>
        </Message>
      </Frame>
    );
  if (!valid)
    return (
      <Frame>
        <Message title={T.errors.notFound}>
          <Link to={TEMPLATES} className="rcs-btn pri no-underline">
            {T.templates}
          </Link>
        </Message>
      </Frame>
    );
  if (busy) return <Frame>{showSkeleton ? <ShellSkeleton label={T.errors.loadTemplate} /> : null}</Frame>;
  if (load.status === "error")
    return (
      <Frame>
        <Message title={load.code === "NOT_FOUND" ? T.errors.notFound : T.errors.loadTemplate} text={load.error}>
          <Btn variant="pri" onClick={() => void dispatch(loadTemplate(templateId))}>
            {T.errors.retry}
          </Btn>
          <Link to={TEMPLATES} className="rcs-btn no-underline">
            {T.templates}
          </Link>
        </Message>
      </Frame>
    );
  return <StudioShell />;
}
