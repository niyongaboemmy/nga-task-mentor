/**
 * Suggestions (replaces the shell's core.suggestions panel): what could be
 * better, each with its one-click fix, and "Apply all" as one undoable
 * step. An applied suggestion collapses and the counter ticks down (plan
 * 8.7); with reduced motion both are instant.
 */
import { AnimatePresence, motion } from "framer-motion";
import { useLiveResult } from "../shell/resultContext";
import { useStudioActions } from "../shell/actionsContext";
import { useStudio } from "../store/hooks";
import { Btn, Pill } from "../ui/controls";
import { CountUp, useMotionSafe } from "../ui/motion";
import Phase6Styles from "../steps/Phase6Styles";
import { INSPECTOR_STRINGS } from "./strings";

const S = INSPECTOR_STRINGS.suggestions;

export default function SuggestionsPanel() {
  const actions = useStudioActions();
  const readOnly = useStudio((s) => s.readOnly);
  const { suggestions } = useLiveResult();
  const m = useMotionSafe();
  const fixable = suggestions.filter((s) => s.fix);
  const bad = suggestions.some((s) => s.level === "bad");
  return (
    <div className="rcs-grp" data-rcs-panel="core.suggestions">
      <Phase6Styles />
      <h3>
        {S.title}
        <Pill tone={bad ? "bad" : suggestions.length ? undefined : "ok"}>{suggestions.length ? <CountUp value={suggestions.length} duration={200} /> : S.allGood}</Pill>
      </h3>
      {suggestions.length ? (
        <div className="rcs-list" aria-live="polite">
          <AnimatePresence initial={false}>
            {suggestions.map((s) => (
              <motion.div key={s.id} className="rcs-item" layout={m.reduce ? false : "position"} exit={{ opacity: 0, height: 0, paddingTop: 0, paddingBottom: 0, marginTop: 0 }} transition={m.t(0.2)} style={{ overflow: "hidden" }}>
                <span className={`st ${s.level}`} aria-hidden="true">
                  {s.level === "bad" ? "!" : s.level === "warn" ? "•" : "i"}
                </span>
                <div>
                  <b>{s.text}</b>
                  <small>{s.detail}</small>
                </div>
                {s.fix ? (
                  <Btn size="sm" disabled={readOnly} onClick={() => actions.applyFix(s.fix!)}>
                    {s.fix.label}
                  </Btn>
                ) : (
                  <span />
                )}
              </motion.div>
            ))}
          </AnimatePresence>
          {fixable.length > 1 ? (
            <Btn block disabled={readOnly} onClick={() => actions.applyFixes(fixable.map((s) => s.fix!))}>
              {S.applyAll(fixable.length)}
            </Btn>
          ) : null}
        </div>
      ) : (
        <p className="rcs-hint">{S.nothing}</p>
      )}
    </div>
  );
}
