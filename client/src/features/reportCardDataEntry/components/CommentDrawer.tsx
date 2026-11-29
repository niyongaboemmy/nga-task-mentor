import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, ShieldOff, Sparkles, Trash2 } from "lucide-react";
import { fillTokens, tokensIn } from "../../../vendor/report-card-engine";
import type { LearnerRow } from "../api/types";
import type { GridColumn } from "../model/columns";
import { checkValue, editText, firstName, isEmpty, MISSING_STATES, valueWarnings } from "../model/values";
import { useEntry } from "../state/context";
import { DE_STRINGS as T } from "../strings";
import { EntrySheet, Pill } from "../ui/Overlay";
import { feedback } from "../ui/feedback";
import RequirementTip from "./RequirementTip";

const TOKENS = ["student.preferred_name", "student.first_name", "subject.name", "class.name", "term.name"];

export interface CellTarget {
  cardId: number;
  colId: string;
}

/**
 * The wide comment editor (plan 11.2): character counter, token chips and a
 * live preview of the printed text ("Amani shows…"), duplicate and token
 * warnings, AI draft / approve / discard, waiver for approvers, previous /
 * next learner and "Save and next missing". Valid text autosaves.
 */
export default function CommentDrawer({
  target,
  rows,
  cols,
  duplicates,
  aiAllowed,
  aiReason,
  onNavigate,
  onClose,
  onWaive,
}: {
  target: CellTarget | null;
  rows: LearnerRow[];
  cols: GridColumn[];
  duplicates: Set<string>;
  aiAllowed: boolean;
  aiReason: string | null;
  onNavigate: (t: CellTarget) => void;
  onClose: () => void;
  onWaive: (t: CellTarget) => void;
}) {
  const entry = useEntry();
  const row = target ? rows.find((r) => r.report_card_id === target.cardId) ?? entry.rows.find((r) => r.report_card_id === target.cardId) : undefined;
  const col = target ? cols.find((c) => c.id === target.colId) ?? entry.columns.find((c) => c.id === target.colId) : undefined;
  const cell = row && col ? row.cells[col.id] : undefined;
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<"ai" | "approve" | "discard" | "unwaive" | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const loadedFor = useRef<string>("");

  // Load the cell's text when the target changes (not on every save echo).
  useEffect(() => {
    const k = target ? `${target.cardId}|${target.colId}` : "";
    if (k === loadedFor.current) return;
    loadedFor.current = k;
    setText(editText(cell));
  }, [target, cell]);

  // An AI draft arriving while the drawer is open replaces the empty text.
  useEffect(() => {
    if (cell?.state === "draft" && !text && typeof cell.value === "string") setText(cell.value);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cell?.state, cell?.value]);

  const v = col?.requirement.validation;
  const len = text.trim().length;
  const error = col && text.trim() ? checkValue(col, text, cell) : null;
  const warnings = col ? valueWarnings(col, text) : [];
  const editable = !!cell?.editable;
  const ui = target ? entry.cellUi[`${target.cardId}|${target.colId}`] : undefined;
  const usesPreferred = tokensIn(text).includes("student.preferred_name");
  const dup = target ? duplicates.has(`${target.cardId}|${target.colId}`) : false;

  const preview = useMemo(() => {
    const name = row?.name ?? "";
    return fillTokens(text, {
      student: { name, first_name: firstName(name), preferred_name: firstName(name), registration: row?.registration_number ?? "" },
      subject: { name: col?.subjectName ?? "", code: "" },
      class: { name: entry.matrix?.cycle.class_name ?? "" },
      term: { name: entry.matrix?.cycle.term ?? "" },
      year: { name: entry.matrix?.cycle.academic_year ?? "" },
    });
  }, [text, row, col, entry.matrix]);

  const order = rows.filter((r) => r.cells[target?.colId ?? ""]);
  const idx = order.findIndex((r) => r.report_card_id === target?.cardId);

  const commitLocal = () => {
    if (!target || !col || !cell || !editable) return;
    if (text === editText(cell)) return;
    entry.setValue(target.cardId, target.colId, text.trim() ? text : null, { immediate: true });
  };

  const change = (next: string) => {
    setText(next);
    if (!target || !col || !editable) return;
    const msg = next.trim() ? checkValue(col, next, cell) : null;
    // Only valid (or cleared) text autosaves; the counter and message guide the rest.
    if (!msg) entry.setValue(target.cardId, target.colId, next.trim() ? next : null);
  };

  const go = (t: CellTarget | null) => {
    commitLocal();
    if (t) onNavigate(t);
  };

  const nextMissing = () => {
    if (!target) return null;
    for (let i = 1; i <= order.length; i++) {
      const r = order[(idx + i) % order.length];
      const c = r?.cells[target.colId];
      if (c && c.editable && (MISSING_STATES.has(c.state) || isEmpty(c.value)) && r.report_card_id !== target.cardId) return { cardId: r.report_card_id, colId: target.colId };
    }
    return null;
  };

  const insertToken = (tok: string) => {
    const el = area.current;
    const ins = `{{${tok}}}`;
    if (!el) return change(text + ins);
    const s = el.selectionStart ?? text.length;
    const e = el.selectionEnd ?? text.length;
    const next = text.slice(0, s) + ins + text.slice(e);
    change(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(s + ins.length, s + ins.length);
    });
  };

  const aiDraft = async () => {
    if (!target) return;
    setBusy("ai");
    const res = await entry.aiDraft([target]);
    setBusy(null);
    if (res.stopped) feedback.error(res.stopped.message, { id: "de-ai" });
    else if (res.drafted) feedback.success(T.ai.drafted(res.drafted));
    else feedback.error(res.failed[0] ?? res.skipped[0] ?? T.ai.nothing, { id: "de-ai" });
  };

  const approve = async () => {
    if (!target || error) return;
    setBusy("approve");
    const out = await entry.setMany([{ cardId: target.cardId, colId: target.colId, value: text, approve: true }]);
    setBusy(null);
    if (out.errors.length) feedback.error(out.errors[0].message);
    else feedback.success(T.ai.approved(1));
  };

  const discard = async () => {
    if (!target) return;
    setBusy("discard");
    const before = text;
    const out = await entry.setMany([{ cardId: target.cardId, colId: target.colId, value: null }]);
    setBusy(null);
    if (out.errors.length) feedback.error(out.errors[0].message);
    else {
      setText("");
      feedback.success(T.ai.discarded, { undo: () => void entry.setMany([{ cardId: target.cardId, colId: target.colId, value: before }], { record: false }) });
    }
  };

  const unwaive = async () => {
    if (!target) return;
    setBusy("unwaive");
    try {
      await entry.unwaive(target.cardId, target.colId);
      feedback.success(T.waiver.removed);
    } catch (e) {
      feedback.error((e as Error).message || T.errors.generic);
    } finally {
      setBusy(null);
    }
  };

  const close = () => {
    commitLocal();
    loadedFor.current = "";
    onClose();
  };

  const missingNow = !!cell && cell.required && MISSING_STATES.has(cell.state);
  const counterTone = v?.maxChars && len > v.maxChars ? "text-red-600 dark:text-red-400" : v?.minChars && len > 0 && len < v.minChars ? "text-amber-700 dark:text-amber-300" : "text-text-secondary-light dark:text-text-secondary-dark";

  return (
    <EntrySheet
      open={!!target && !!row && !!col}
      onClose={close}
      title={col && row ? T.drawer.title(col.short, row.name ?? "") : ""}
      subtitle={col ? <span className="inline-flex items-center gap-1">{col.requirement.label} {col ? <RequirementTip requirement={col.requirement} /> : null}</span> : undefined}
      footer={
        <>
          <span className="flex gap-1">
            <Pill variant="ghost" onClick={() => go(idx > 0 ? { cardId: order[idx - 1].report_card_id, colId: target!.colId } : null)} disabled={idx <= 0} aria-label={T.drawer.prev}>
              <ChevronLeft className="h-4 w-4" />
            </Pill>
            <Pill variant="ghost" onClick={() => go(idx < order.length - 1 ? { cardId: order[idx + 1].report_card_id, colId: target!.colId } : null)} disabled={idx < 0 || idx >= order.length - 1} aria-label={T.drawer.next}>
              <ChevronRight className="h-4 w-4" />
            </Pill>
          </span>
          <span className="flex items-center gap-2">
            <span className="text-xs text-text-secondary-light dark:text-text-secondary-dark" aria-live="polite">
              {ui?.status === "saving" ? T.states.saving : ui?.status === "saved" ? T.states.saved : ui?.status === "error" ? ui.message : ""}
            </span>
            <Pill onClick={close}>{T.drawer.close}</Pill>
            <Pill
              variant="primary"
              disabled={!editable || !!error}
              onClick={() => {
                const nm = nextMissing();
                if (nm) go(nm);
                else close();
              }}
            >
              {T.drawer.saveNext}
            </Pill>
          </span>
        </>
      }
    >
      {!cell || !col ? null : (
        <div className="space-y-4">
          {cell.state === "draft" ? (
            <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-dashed border-blue-400 bg-blue-50 px-3 py-2 text-sm text-blue-900 dark:border-blue-400/50 dark:bg-blue-500/10 dark:text-blue-100">
              <Sparkles className="h-4 w-4 flex-none" />
              <span className="min-w-0 flex-1">{T.drawer.draftHelp}</span>
              {editable ? (
                <>
                  <Pill variant="primary" onClick={() => void approve()} busy={busy === "approve"} disabled={!!error}>
                    <Check className="h-4 w-4" /> {T.drawer.approve}
                  </Pill>
                  <Pill variant="danger" onClick={() => void discard()} busy={busy === "discard"}>
                    <Trash2 className="h-4 w-4" /> {T.drawer.discard}
                  </Pill>
                </>
              ) : null}
            </div>
          ) : null}
          {cell.waiver ? (
            <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-text-primary-light dark:border-panel-line dark:bg-panel-raised dark:text-text-primary-dark">
              <ShieldOff className="h-4 w-4 flex-none text-gray-500" />
              <span className="min-w-0 flex-1">{T.drawer.waived(cell.waiver.reason)}</span>
              {entry.me.approver ? (
                <Pill variant="ghost" onClick={() => void unwaive()} busy={busy === "unwaive"}>
                  {T.drawer.removeWaiver}
                </Pill>
              ) : null}
            </div>
          ) : null}
          {!editable ? <p className="text-sm text-text-secondary-light dark:text-text-secondary-dark">{row?.status !== "draft" ? T.grid.locked : T.drawer.readOnly}</p> : null}

          <div>
            <textarea
              ref={area}
              data-autofocus
              value={text}
              readOnly={!editable}
              onChange={(e) => change(e.target.value)}
              onBlur={commitLocal}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  const nm = nextMissing();
                  if (nm) go(nm);
                  else close();
                }
              }}
              rows={6}
              aria-label={col.label}
              aria-invalid={!!error}
              aria-describedby="de-drawer-help"
              className={`w-full resize-y rounded-2xl border bg-white px-3 py-2.5 text-[15px] leading-relaxed text-text-primary-light focus:outline-none focus:ring-2 dark:bg-panel-raised dark:text-text-primary-dark ${
                error ? "border-red-400 focus:ring-red-500/30" : "border-gray-200 focus:border-blue-500 focus:ring-blue-500/20 dark:border-panel-line"
              }`}
            />
            <div id="de-drawer-help" className="mt-1 flex items-start justify-between gap-3 text-xs">
              <span className={error ? "text-red-600 dark:text-red-400" : "text-text-secondary-light dark:text-text-secondary-dark"}>{error ?? (v?.minChars ? T.drawer.min(v.minChars) : "")}</span>
              <span className={`flex-none tabular-nums ${counterTone}`}>{T.drawer.counter(len, v?.maxChars)}</span>
            </div>
          </div>

          {editable ? (
            <div>
              <p className="mb-1 text-xs font-medium text-text-secondary-light dark:text-text-secondary-dark">
                {T.drawer.tokens} <span className="font-normal">· {T.drawer.tokenHelp}</span>
              </p>
              <div className="flex flex-wrap gap-1.5">
                {TOKENS.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => insertToken(t)}
                    className="rounded-full border border-gray-200 px-2.5 py-1 font-mono text-[11px] text-text-primary-light hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-panel-line dark:text-text-primary-dark dark:hover:bg-white/5"
                  >
                    {`{{${t}}}`}
                  </button>
                ))}
                {aiAllowed && isEmpty(text) ? (
                  <Pill onClick={() => void aiDraft()} busy={busy === "ai"} className="ml-auto">
                    <Sparkles className="h-4 w-4" /> {T.toolbar.aiDraft}
                  </Pill>
                ) : !aiAllowed && aiReason ? (
                  <span className="ml-auto text-[11px] text-text-secondary-light dark:text-text-secondary-dark" title={aiReason}>
                    {T.ai.off}
                  </span>
                ) : null}
              </div>
            </div>
          ) : null}

          <section aria-label={T.drawer.preview} className="rounded-2xl border border-gray-200 bg-[#fffef9] px-4 py-3 text-[14px] leading-relaxed text-gray-900 [color-scheme:light] dark:border-panel-line">
            <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-gray-500">{T.drawer.preview}</p>
            {preview.trim() ? <p className="whitespace-pre-wrap">{preview}</p> : <p className="text-gray-400">{T.drawer.previewEmpty}</p>}
          </section>

          {usesPreferred || warnings.length || dup ? (
            <ul className="space-y-1 text-xs text-amber-800 dark:text-amber-300">
              {usesPreferred ? <li>{T.drawer.preferredFallback}</li> : null}
              {warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
              {dup ? <li>{T.drawer.duplicate}</li> : null}
            </ul>
          ) : null}

          {entry.me.approver && missingNow && !cell.waiver ? (
            <Pill variant="ghost" onClick={() => target && onWaive(target)}>
              <ShieldOff className="h-4 w-4" /> {T.drawer.waive}
            </Pill>
          ) : null}
        </div>
      )}
    </EntrySheet>
  );
}
