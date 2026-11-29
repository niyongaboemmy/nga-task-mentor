/**
 * Where a template is used: the whole school, programmes, grades or single
 * classes, for term cards, the year card or both. Each chip applies at once
 * (spinner on the chip, toast with Undo); a change that moves a scope from
 * another template or touches an open report cycle asks first.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, Loader2 } from "lucide-react";
import { toStudioError } from "../api/errors";
import StudioDialog from "../ui/StudioDialog";
import InfoTip from "../ui/InfoTip";
import { Btn, Seg } from "../ui/controls";
import { RowsSkeleton } from "../ui/skeletons";
import { FadeIn } from "../ui/motion";
import { notify } from "../ui/notify";
import { useDelayedFlag } from "../hooks/useDelayedFlag";
import { managerApi } from "./api";
import { useDirectory, type Directory } from "./directory";
import { bindingKey, planBindings, scopeKey, useApplyBindings, type BindingPlan } from "./bindingsFlow";
import MoveConfirmDialog from "./MoveConfirmDialog";
import type { BindingCardKind, BindingScope, ManagerTemplate, TemplateBinding } from "./types";
import { MANAGER_STRINGS as M } from "./strings";

export interface BindingsDialogProps {
  templateId: number;
  onClose: () => void;
  /** Called after every saved change with the template's new bindings. */
  onChanged?: (bindings: TemplateBinding[]) => void;
}

interface ChipDef {
  scope: BindingScope;
  id: number | null;
  name: string;
  hint?: string;
}

export default function BindingsDialog({ templateId, onClose, onChanged }: BindingsDialogProps) {
  const { state: dirState, refresh } = useDirectory();
  const dir: Directory | null = dirState.status === "ready" ? dirState.data : null;
  const [templates, setTemplates] = useState<ManagerTemplate[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [kind, setKind] = useState<BindingCardKind>("any");
  const [advanced, setAdvanced] = useState(false);
  const [pending, setPending] = useState<{ plan: BindingPlan; busy: string } | null>(null);

  useEffect(() => {
    let live = true;
    setListError(null);
    managerApi
      .list({ archived: true })
      .then((l) => live && setTemplates(l))
      .catch((e) => {
        if (!live) return;
        const err = toStudioError(e);
        setListError(err.message);
        notify.error(M.loadError, { detail: err.message, actionLabel: M.errors.retry, onAction: () => setTick((n) => n + 1) });
      });
    return () => {
      live = false;
    };
  }, [tick]);

  const target = templates?.find((t) => t.id === templateId) ?? null;
  const loading = (!templates && !listError) || dirState.status === "loading" || dirState.status === "idle";
  const showSkeleton = useDelayedFlag(loading);

  useEffect(() => {
    // New chips default to the kind this template already uses.
    if (target?.bindings.length && target.bindings.every((b) => b.card_kind === target.bindings[0].card_kind)) setKind(target.bindings[0].card_kind);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target?.id]);

  const changed = useCallback(
    (plan: BindingPlan, saved: TemplateBinding[]) => {
      const movedKeys = new Set(plan.moves.map((m) => bindingKey(m.binding)));
      setTemplates((list) =>
        (list || []).map((t) => (t.id === plan.templateId ? { ...t, bindings: saved } : movedKeys.size ? { ...t, bindings: t.bindings.filter((b) => !movedKeys.has(bindingKey(b))) } : t)),
      );
      onChanged?.(saved);
    },
    [onChanged],
  );
  const { apply, busyKey } = useApplyBindings({ dir, onChanged: () => setTick((n) => n + 1) });

  const run = async (plan: BindingPlan, busy: string) => {
    const res = await apply(plan, busy);
    if (res.ok && res.bindings) changed(plan, res.bindings);
    setPending(null);
  };

  const toggle = (chip: ChipDef) => {
    if (!target || !templates || busyKey) return;
    const sk = scopeKey({ scope: chip.scope, scope_id: chip.id });
    const has = target.bindings.some((b) => scopeKey(b) === sk);
    const next = has ? target.bindings.filter((b) => scopeKey(b) !== sk) : [...target.bindings, { scope: chip.scope, scope_id: chip.scope === "tenant" ? null : chip.id, card_kind: kind }];
    const plan = planBindings(templates, target, next, dir);
    if (plan.needsConfirm) setPending({ plan, busy: sk });
    else void run(plan, sk);
  };

  const owners = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of templates ?? []) if (t.id !== templateId) for (const b of t.bindings) map.set(scopeKey(b), t.name);
    return map;
  }, [templates, templateId]);

  const chips = (list: ChipDef[]) => (
    <div className="flex flex-wrap gap-1.5">
      {list.map((c) => {
        const sk = scopeKey({ scope: c.scope, scope_id: c.id });
        const mine = target?.bindings.find((b) => scopeKey(b) === sk) ?? null;
        const other = owners.get(sk);
        const busy = busyKey === sk;
        return (
          <button
            key={sk}
            type="button"
            className="rcs-chip"
            aria-pressed={!!mine}
            aria-busy={busy}
            disabled={!!busyKey || target?.status === "archived"}
            title={mine ? M.bindings.usesThis : other ? M.bindings.usesOther(other) : c.hint}
            onClick={() => toggle(c)}
          >
            {busy ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : null}
            {c.name}
            {mine && mine.card_kind !== "any" ? <span className="rcs-hint">· {M.bindings.kinds[mine.card_kind]}</span> : null}
            {!mine && other ? <b aria-label={M.bindings.usesOther(other)}>·</b> : null}
          </button>
        );
      })}
    </div>
  );

  const body = () => {
    if (showSkeleton) return <RowsSkeleton rows={4} />;
    if (loading) return <div style={{ minHeight: 176 }} />;
    if (listError || dirState.status === "error" || !target)
      return (
        <div className="rcs-item" role="alert">
          <span className="st bad">!</span>
          <div>
            <b>{M.bindings.directoryFailed}</b>
            <small>{listError || (dirState.status === "error" ? dirState.error : "")}</small>
          </div>
          <Btn
            size="sm"
            onClick={() => {
              setTick((n) => n + 1);
              void refresh().catch(() => undefined);
            }}
          >
            {M.errors.retry}
          </Btn>
        </div>
      );
    const d = dir!;
    return (
      <FadeIn className="grid gap-4">
        {target.status === "archived" ? <p className="rcs-notice warn !m-0">{M.bindings.archived}</p> : null}
        <div className="rcs-row items-center justify-between gap-2">
          <span className="rcs-hint">{M.bindings.kind}</span>
          <Seg small label={M.bindings.kind} value={kind} onChange={setKind} options={(["any", "termly", "annual"] as const).map((k) => ({ value: k, label: M.bindings.kinds[k] }))} />
        </div>
        <section className="rcs-grp">
          <h3>{M.bindings.school}</h3>
          {chips([{ scope: "tenant", id: null, name: M.bindings.school, hint: M.bindings.schoolHint }])}
          <p className="rcs-hint">{M.bindings.schoolHint}</p>
        </section>
        <section className="rcs-grp">
          <h3>{M.bindings.programmes}</h3>
          {d.programmes.length ? chips(d.programmes.map((p) => ({ scope: "program", id: p.id, name: p.name, hint: M.coverage.classes(p.classIds.length) }))) : <p className="rcs-hint">{M.bindings.noDirectory}</p>}
        </section>
        <section className="rcs-grp">
          <button type="button" className="rcs-btn ghost sm justify-self-start" aria-expanded={advanced} onClick={() => setAdvanced((v) => !v)}>
            <ChevronDown size={14} aria-hidden="true" style={{ transform: advanced ? "rotate(180deg)" : undefined }} /> {M.bindings.advanced}
          </button>
          {advanced ? (
            <FadeIn className="grid gap-3">
              <div className="grid gap-1.5">
                <span className="rcs-hint">{M.bindings.grades}</span>
                {chips(d.grades.map((g) => ({ scope: "grade", id: g.id, name: g.name, hint: M.coverage.classes(g.classIds.length) })))}
              </div>
              <div className="grid gap-1.5">
                <span className="rcs-hint">{M.bindings.classes}</span>
                <div className="rcs-scroll max-h-48">{chips(d.classes.map((c) => ({ scope: "class_group", id: c.id, name: c.name })))}</div>
              </div>
            </FadeIn>
          ) : null}
        </section>
      </FadeIn>
    );
  };

  return (
    <>
      <StudioDialog label={M.bindings.title(target?.name ?? "")} onClose={busyKey ? () => undefined : onClose} wide>
        <div className="grid gap-1">
          <h2 className="flex items-center gap-2">
            {M.bindings.title(target?.name ?? "…")} <InfoTip term="binding" />
          </h2>
          <p className="rcs-hint">{M.bindings.subtitle}</p>
        </div>
        <div aria-busy={loading} className="grid gap-3">
          {body()}
          <span className="sr-only" role="status" aria-live="polite">
            {loading ? M.bindings.loading : ""}
          </span>
        </div>
        <div className="rcs-row justify-end">
          <Btn variant="pri" onClick={onClose} disabled={!!busyKey}>
            {M.versions.close}
          </Btn>
        </div>
      </StudioDialog>
      {pending ? <MoveConfirmDialog plan={pending.plan} dir={dir} busy={busyKey === pending.busy} onCancel={() => setPending(null)} onConfirm={() => void run(pending.plan, pending.busy)} /> : null}
    </>
  );
}
