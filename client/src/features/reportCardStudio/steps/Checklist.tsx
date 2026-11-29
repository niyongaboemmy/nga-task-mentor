/**
 * The publish checklist with progress: template validity (checked again by
 * the server, which is the authority), results not assessed, subjects
 * without a teacher, learners looked at and bindings. Items carry one-click
 * fixes; ticks animate in when an item turns green.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { RefreshCw } from "lucide-react";
import type { TemplateDefinition, ValidationIssue } from "../../../vendor/report-card-engine";
import { studioApi } from "../api/studioApi";
import { toStudioError } from "../api/errors";
import type { TemplateBinding } from "../api/types";
import { useStudio } from "../store/hooks";
import { useStudioActions } from "../shell/actionsContext";
import { useLiveResult } from "../shell/resultContext";
import { useDelayedFlag } from "../hooks/useDelayedFlag";
import { Btn } from "../ui/controls";
import { notify } from "../ui/notify";
import { useMotionSafe } from "../ui/motion";
import { useStudioSession } from "../canvas/session";
import { GroupTitle } from "./fields";
import { buildChecklist, type CheckItem } from "./publishModel";
import { GUIDE_STRINGS } from "./strings";

const S = GUIDE_STRINGS.publish;
const NO_BINDINGS: TemplateBinding[] = [];

function StatusIcon({ item, busy }: { item: CheckItem; busy: boolean }) {
  const m = useMotionSafe();
  if (busy && item.id === "valid")
    return (
      <span className="st rcs6-item-spin" aria-hidden="true">
        <span className="rcs6-spin" />
      </span>
    );
  return (
    <motion.span key={`${item.id}:${item.ok}`} className={`st ${item.level}`} initial={m.reduce ? false : { scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={m.t(0.2)} aria-hidden="true">
      {item.ok ? "✓" : item.level === "bad" ? "!" : "•"}
    </motion.span>
  );
}

export default function Checklist({ bindingName, onBindings }: { bindingName: (b: TemplateBinding) => string; onBindings: () => void }) {
  const actions = useStudioActions();
  const templateId = useStudio((s) => s.templateId);
  const draft = useStudio((s) => s.doc?.draft ?? null);
  const data = useStudio((s) => s.sample.data);
  const bindings = useStudio((s) => s.template?.bindings ?? NO_BINDINGS);
  const { issues: clientIssues, result } = useLiveResult();
  const seen = useStudioSession((s) => s.seen);
  const problems = useStudio((s) => s.view.problems);
  const [server, setServer] = useState<{ draft: TemplateDefinition; issues: ValidationIssue[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const showBusy = useDelayedFlag(busy);
  const alive = useRef(true);

  const check = useCallback(
    async (manual: boolean) => {
      if (templateId == null || !draft) return;
      setBusy(true);
      try {
        const res = await studioApi.validate(templateId, draft);
        if (!alive.current) return;
        setServer({ draft, issues: Array.isArray(res.issues) ? res.issues : [] });
        if (manual) notify.success(S.checked);
      } catch (e) {
        if (!alive.current) return;
        const err = toStudioError(e);
        notify.error(`${S.checkFailed} ${err.message}`, { actionLabel: S.retry, onAction: () => void check(true) });
      } finally {
        if (alive.current) setBusy(false);
      }
    },
    [templateId, draft],
  );

  // Ask the server once when the step opens; "Check again" asks after edits.
  useEffect(() => {
    alive.current = true;
    void check(false);
    return () => {
      alive.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [templateId]);

  // Server issues apply only to the draft they were computed for.
  const issues = server && server.draft === draft ? server.issues : clientIssues;
  const items = useMemo(() => buildChecklist({ issues, result, data, seen, bindings, bindingNames: bindingName }), [issues, result, data, seen, bindings, bindingName]);
  const okN = items.filter((i) => i.ok).length;

  const run = (item: CheckItem) => {
    const a = item.action;
    if (!a) return;
    if (a.kind === "problems") {
      // The toggle shows its own toast; when it is already on, remind what it highlights.
      if (!problems) actions.toggleProblems();
      else notify.info(S.notAssessedDetail);
    } else if (a.kind === "next_learner") actions.stepLearner(1);
    else if (a.kind === "bindings") onBindings();
    else if (a.kind === "fix_all" && a.fixes) {
      const n = actions.applyFixes(a.fixes);
      if (n) notify.info(S.fixesApplied(n));
    }
  };

  return (
    <div className="rcs-grp" aria-busy={busy}>
      <GroupTitle
        term="draft_live"
        aside={
          <span className="inline-flex items-center gap-2">
            <span className="rcs-hint">{S.ofN(okN, items.length)}</span>
            <button type="button" className="rcs-ico" style={{ width: 28, height: 28 }} aria-label={S.recheck} title={S.recheck} disabled={busy || templateId == null} onClick={() => void check(true)}>
              <RefreshCw size={13} aria-hidden="true" className={showBusy ? "animate-spin motion-reduce:animate-none" : ""} />
            </button>
          </span>
        }
      >
        {S.checklist}
      </GroupTitle>
      <div className="rcs-meter" role="progressbar" aria-label={S.checklist} aria-valuemin={0} aria-valuemax={items.length} aria-valuenow={okN}>
        <i style={{ width: `${(okN / Math.max(1, items.length)) * 100}%`, transition: "width .2s ease-out" }} />
      </div>
      {showBusy ? (
        <p className="rcs-hint" role="status">
          {S.checking}
        </p>
      ) : null}
      <div className="rcs-list">
        {items.map((it) => (
          <div className="rcs-item" key={it.id}>
            <StatusIcon item={it} busy={showBusy} />
            <div>
              <b>{it.text}</b>
              {it.detail ? <small>{it.detail}</small> : null}
              {it.issues?.map((i) => (
                <small key={`${i.code}:${i.path}`} className="flex items-center justify-between gap-2">
                  <span>{i.message}</span>
                  {i.fix ? (
                    <button type="button" className="rcs-btn sm" onClick={() => actions.applyFix(i.fix!)}>
                      {i.fix.label}
                    </button>
                  ) : null}
                </small>
              ))}
            </div>
            {it.action ? (
              <Btn size="sm" onClick={() => run(it)}>
                {it.action.label}
              </Btn>
            ) : (
              <span />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
