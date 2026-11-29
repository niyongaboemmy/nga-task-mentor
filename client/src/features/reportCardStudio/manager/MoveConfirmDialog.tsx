/**
 * Confirmation before a binding change that moves a programme / grade /
 * class from another template or reaches classes with an open report
 * cycle: lists what moves, the classes affected and the open cycles.
 */
import { useState } from "react";
import { ArrowRight, Loader2 } from "lucide-react";
import StudioDialog from "../ui/StudioDialog";
import InfoTip from "../ui/InfoTip";
import { Btn } from "../ui/controls";
import { bindingLabel, type BindingPlan } from "./bindingsFlow";
import type { Directory } from "./directory";
import { MANAGER_STRINGS as M } from "./strings";

const PREVIEW = 8;

function Names({ items }: { items: string[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, PREVIEW);
  return (
    <span className="rcs-hint">
      {shown.join(", ")}
      {items.length > PREVIEW && !all ? (
        <>
          {" "}
          <button type="button" className="rounded-full px-1.5 font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-softer)]" onClick={() => setAll(true)}>
            {`+${items.length - PREVIEW}`}
          </button>
        </>
      ) : null}
    </span>
  );
}

export default function MoveConfirmDialog({ plan, dir, busy, onConfirm, onCancel }: { plan: BindingPlan; dir: Directory | null; busy: boolean; onConfirm: () => void; onCancel: () => void }) {
  return (
    <StudioDialog label={M.bindings.confirmTitle} onClose={busy ? () => undefined : onCancel}>
      <h2>{M.bindings.confirmTitle}</h2>
      <p className="rcs-hint flex items-start gap-1">
        <span>{M.bindings.confirmText}</span> <InfoTip term="snapshot" />
      </p>
      {plan.moves.length ? (
        <ul className="rcs-list" aria-label={M.bindings.confirmTitle}>
          {plan.moves.map((m) => (
            <li key={`${m.binding.scope}:${m.binding.scope_id}:${m.binding.card_kind}`} className="rcs-item">
              <span className="st info">
                <ArrowRight size={12} aria-hidden="true" />
              </span>
              <div>
                <b>{bindingLabel(dir, m.binding)}</b>
                <small>{M.bindings.movesFrom(m.from.name, plan.templateName)}</small>
              </div>
              <span />
            </li>
          ))}
        </ul>
      ) : null}
      <dl className="rcs-kv">
        <dt>{M.bindings.affected(plan.classes.length)}</dt>
        <dd>{plan.classes.length ? <Names items={plan.classes.map((c) => c.name)} /> : "–"}</dd>
        <dt>{M.bindings.openCycles(plan.openCycles.length)}</dt>
        <dd>
          {plan.openCycles.length ? (
            <span className="grid gap-0.5">
              <Names items={plan.openCycles.map((c) => c.name)} />
              <span className="rcs-hint" style={{ color: "var(--warn)" }}>
                {M.bindings.openCyclesHint}
              </span>
            </span>
          ) : (
            <span className="rcs-hint">{M.bindings.noOpenCycles}</span>
          )}
        </dd>
      </dl>
      <div className="rcs-row justify-end">
        <Btn variant="ghost" onClick={onCancel} disabled={busy}>
          {M.bindings.back}
        </Btn>
        <Btn variant="pri" onClick={onConfirm} disabled={busy} autoFocus>
          {busy ? (
            <>
              <Loader2 size={14} className="animate-spin" aria-hidden="true" /> {M.bindings.saving}
            </>
          ) : (
            M.bindings.confirm
          )}
        </Btn>
      </div>
    </StudioDialog>
  );
}
