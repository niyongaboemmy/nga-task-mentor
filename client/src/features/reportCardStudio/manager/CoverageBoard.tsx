/**
 * Programme coverage board: which card every programme's classes use, how
 * (programme, grade, class or school card), and the classes with no card
 * at all, flagged. Managers can give a programme its card from here; the
 * move asks first when it takes the programme from another card or touches
 * an open report cycle.
 */
import { useMemo, useState } from "react";
import { AlertTriangle, ChevronDown, RefreshCw } from "lucide-react";
import Select from "../../../components/ui/Select";
import InfoTip from "../ui/InfoTip";
import { Btn, IconButton, Pill } from "../ui/controls";
import { FadeIn } from "../ui/motion";
import { RowsSkeleton } from "../ui/skeletons";
import { useDelayedFlag } from "../hooks/useDelayedFlag";
import { useDirectory, type DirClass } from "./directory";
import { planBindings, scopeKey, useApplyBindings, type BindingPlan } from "./bindingsFlow";
import MoveConfirmDialog from "./MoveConfirmDialog";
import type { BindingScope, ManagerTemplate } from "./types";
import { MANAGER_STRINGS as M } from "./strings";

const VIA: Record<BindingScope, string> = { tenant: M.coverage.viaSchool, program: M.coverage.viaProgramme, grade: M.coverage.viaGrade, class_group: M.coverage.viaClass };

interface Row {
  key: string;
  programId: number | null;
  name: string;
  classes: DirClass[];
}

function summary(classes: DirClass[]) {
  const ids = new Set(classes.map((c) => (c.template ? c.template.id : 0)));
  const first = classes[0]?.template ?? null;
  const uncovered = classes.filter((c) => !c.template).length;
  return { mixed: ids.size > 1, first, uncovered, open: classes.filter((c) => c.openCycle).length };
}

function ProgrammeRow({ row, templates, canManage, busy, onChoose }: { row: Row; templates: ManagerTemplate[]; canManage: boolean; busy: boolean; onChoose: (row: Row, templateId: number) => void }) {
  const [open, setOpen] = useState(false);
  const s = summary(row.classes);
  const own = row.programId != null ? templates.find((t) => t.bindings.some((b) => scopeKey(b) === scopeKey({ scope: "program", scope_id: row.programId }))) : null;
  const flagged = s.uncovered > 0;
  return (
    <li className="rcs-item" style={{ gridTemplateColumns: "22px minmax(0,1fr) auto", borderColor: flagged ? "var(--warn)" : undefined }}>
      <span className={`st ${flagged ? "warn" : "ok"}`}>{flagged ? <AlertTriangle size={12} aria-hidden="true" /> : "✓"}</span>
      <div className="min-w-0">
        <b className="flex flex-wrap items-center gap-1.5">
          {row.name}
          <span className="rcs-hint font-normal">· {M.coverage.classes(row.classes.length)}</span>
          {s.open ? <Pill tone="warn">{`${s.open} ${M.coverage.openCycle.toLowerCase()}`}</Pill> : null}
        </b>
        <small>
          {s.mixed ? M.coverage.mixed : s.first ? `${M.coverage.uses(s.first.name, s.first.version)} · ${s.first.via ? VIA[s.first.via] : ""}` : <span style={{ color: "var(--warn)" }}>{M.coverage.none}</span>}
        </small>
        <button type="button" className="mt-1 inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-xs text-[var(--accent-text)] hover:bg-[var(--accent-softer)]" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <ChevronDown size={12} aria-hidden="true" style={{ transform: open ? "rotate(180deg)" : undefined }} /> {M.coverage.classes(row.classes.length)}
        </button>
        {open ? (
          <FadeIn>
            <ul className="mt-1 grid gap-0.5 text-xs">
              {row.classes.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center gap-1.5">
                  <span className="font-medium">{c.name}</span>
                  <span className="rcs-hint">{c.template ? `${M.coverage.uses(c.template.name, c.template.version)} · ${c.template.via ? VIA[c.template.via] : ""}` : M.coverage.none}</span>
                  {c.openCycle ? <Pill tone="warn">{M.coverage.openCycle}</Pill> : null}
                </li>
              ))}
            </ul>
          </FadeIn>
        ) : null}
      </div>
      {canManage && row.programId != null ? (
        <div className="w-44">
          <Select
            size="sm"
            aria-label={M.coverage.chooseFor(row.name)}
            value={own ? String(own.id) : ""}
            placeholder={M.coverage.choose}
            disabled={busy}
            onValueChange={(v) => v && Number(v) !== own?.id && onChoose(row, Number(v))}
          >
            <option value="">{M.coverage.choose}</option>
            {templates
              .filter((t) => t.status !== "archived")
              .map((t) => (
                <option key={t.id} value={String(t.id)}>
                  {t.name}
                </option>
              ))}
          </Select>
        </div>
      ) : (
        <span />
      )}
    </li>
  );
}

export default function CoverageBoard({ templates, canManage, onChanged }: { templates: ManagerTemplate[]; canManage: boolean; onChanged?: () => void }) {
  const { state, refresh, refreshing } = useDirectory();
  const dir = state.status === "ready" ? state.data : null;
  const showSkeleton = useDelayedFlag(state.status === "loading" || state.status === "idle");
  const { apply, busyKey } = useApplyBindings({ dir, onChanged });
  const [pending, setPending] = useState<BindingPlan | null>(null);

  const rows: Row[] = useMemo(() => {
    if (!dir) return [];
    const out: Row[] = dir.programmes.map((p) => ({ key: `p${p.id}`, programId: p.id, name: p.name, classes: dir.classes.filter((c) => c.programId === p.id) }));
    const loose = dir.classes.filter((c) => c.programId == null);
    if (loose.length) out.push({ key: "none", programId: null, name: M.coverage.noProgramme, classes: loose });
    // Programmes with classes lacking a card first.
    return out.sort((a, b) => Number(summary(b.classes).uncovered > 0) - Number(summary(a.classes).uncovered > 0) || a.name.localeCompare(b.name));
  }, [dir]);

  const choose = (row: Row, templateId: number) => {
    const target = templates.find((t) => t.id === templateId);
    if (!target || row.programId == null) return;
    const kept = target.bindings.filter((b) => scopeKey(b) !== scopeKey({ scope: "program", scope_id: row.programId }));
    const plan = planBindings(templates, target, [...kept, { scope: "program", scope_id: row.programId, card_kind: "any" }], dir);
    if (plan.needsConfirm) setPending(plan);
    else void apply(plan, `p${row.programId}`);
  };

  return (
    <section className="rcs-pane grid gap-3 p-4" aria-labelledby="rcs-coverage-title" aria-busy={state.status === "loading"}>
      <header className="rcs-row items-start justify-between gap-2">
        <div className="grid gap-0.5">
          <h2 id="rcs-coverage-title" className="flex items-center gap-1.5 text-base font-semibold">
            {M.coverage.title} <InfoTip term="coverage" />
          </h2>
          <p className="rcs-hint max-w-2xl">{M.coverage.subtitle}</p>
        </div>
        <div className="rcs-row">
          {dir ? dir.uncovered ? <Pill tone="warn">{M.coverage.uncovered(dir.uncovered)}</Pill> : <Pill tone="ok">{M.coverage.allCovered}</Pill> : null}
          <IconButton label={M.coverage.refresh} onClick={() => void refresh().catch(() => undefined)} disabled={refreshing}>
            <RefreshCw size={14} aria-hidden="true" className={refreshing ? "animate-spin" : undefined} />
          </IconButton>
        </div>
      </header>
      {showSkeleton ? (
        <RowsSkeleton rows={4} />
      ) : state.status === "error" ? (
        <div className="rcs-item" role="alert">
          <span className="st bad">!</span>
          <div>
            <b>{M.coverage.loadError}</b>
            <small>{state.error}</small>
          </div>
          <Btn size="sm" onClick={() => void refresh().catch(() => undefined)}>
            {M.errors.retry}
          </Btn>
        </div>
      ) : dir && !rows.length ? (
        <p className="rcs-hint">{M.coverage.noClasses}</p>
      ) : dir ? (
        <FadeIn>
          <ul className="grid gap-2 md:grid-cols-2" aria-label={M.coverage.title}>
            {rows.map((r) => (
              <ProgrammeRow key={r.key} row={r} templates={templates} canManage={canManage} busy={busyKey === r.key || !!pending} onChoose={choose} />
            ))}
          </ul>
        </FadeIn>
      ) : (
        <div style={{ minHeight: 120 }} />
      )}
      {pending ? (
        <MoveConfirmDialog
          plan={pending}
          dir={dir}
          busy={busyKey === "confirm"}
          onCancel={() => setPending(null)}
          onConfirm={() => void apply(pending, "confirm").then(() => setPending(null))}
        />
      ) : null}
    </section>
  );
}
