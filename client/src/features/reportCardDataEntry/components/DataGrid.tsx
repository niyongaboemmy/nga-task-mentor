import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Lock, MoreHorizontal, Sparkles, Undo2, Wand2 } from "lucide-react";
import type { LearnerRow } from "../api/types";
import { canEdit, groupSpans, type GridColumn } from "../model/columns";
import { checkValue, copyText, displayValue, editText, parseInput, sameValue } from "../model/values";
import { parseTsv, toTsv } from "../model/tsv";
import { useEntry } from "../state/context";
import { DE_STRINGS as T } from "../strings";
import { feedback } from "../ui/feedback";
import CellEditor, { type CommitMove } from "./CellEditor";
import GridCell from "./GridCell";
import RequirementTip from "./RequirementTip";
import { CompletenessRing } from "./Completeness";

export interface PasteChange {
  cardId: number;
  colId: string;
  name: string;
  label: string;
  from: string;
  to: unknown;
  toText: string;
}

export interface PastePlan {
  changes: PasteChange[];
  invalid: Array<{ name: string; label: string; text: string; error: string }>;
  skipped: number;
}

interface Pos {
  r: number;
  c: number;
}

const SKIP = Symbol("skip");
const GROUP_ROW_PX = 26;
const FIRST_COL_PX = 220;

/**
 * "Data to complete" grid (plan 11.2): rows are learners, columns the
 * template's requirements, grouped; frozen first column and header. A
 * spreadsheet keyboard (arrows, Tab, Enter, F2, Esc, type to replace,
 * Shift+arrows ranges, ⌘C / ⌘V, ⌘D fill down, ⌘Z row undo, Delete).
 */
export default function DataGrid({
  rows,
  cols,
  duplicates,
  focusColumn,
  missingByCol,
  aiAllowed,
  onOpenDrawer,
  onPastePlan,
  onApplyAll,
  onAiDraftColumn,
}: {
  rows: LearnerRow[];
  cols: GridColumn[];
  duplicates: Set<string>;
  focusColumn?: string | null;
  missingByCol: Map<string, number>;
  aiAllowed: boolean;
  onOpenDrawer: (cardId: number, colId: string) => void;
  onPastePlan: (plan: PastePlan) => void;
  onApplyAll: (col: GridColumn) => void;
  onAiDraftColumn: (col: GridColumn) => void;
}) {
  const entry = useEntry();
  const { cellUi, setValue, setMany, undoRow, canUndoRow, retryCell, undoVersion, matrix } = entry;
  const [active, setActive] = useState<Pos>({ r: 0, c: 0 });
  const [anchor, setAnchor] = useState<Pos | null>(null);
  const [editing, setEditing] = useState<{ pos: Pos; initial?: string } | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  void undoVersion;

  // Keep the active cell inside the grid when filters change its size.
  useEffect(() => {
    setActive((a) => ({ r: Math.min(a.r, Math.max(0, rows.length - 1)), c: Math.min(a.c, Math.max(0, cols.length - 1)) }));
  }, [rows.length, cols.length]);

  useEffect(() => {
    if (!focusColumn) return;
    const c = cols.findIndex((x) => x.id === focusColumn || x.requirement.key === focusColumn);
    if (c >= 0) {
      setActive({ r: 0, c });
      setAnchor(null);
      scroller.current?.focus();
    }
  }, [focusColumn, cols]);

  useEffect(() => {
    // Only follow the cursor while the grid has focus (never scroll the page on mount).
    if (!scroller.current?.contains(document.activeElement)) return;
    const el = scroller.current.querySelector<HTMLElement>(`[data-cell="${active.r}:${active.c}"]`);
    el?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active]);

  const range = useMemo(() => {
    const a = anchor ?? active;
    return { r0: Math.min(a.r, active.r), r1: Math.max(a.r, active.r), c0: Math.min(a.c, active.c), c1: Math.max(a.c, active.c) };
  }, [anchor, active]);
  const inRange = (r: number, c: number) => r >= range.r0 && r <= range.r1 && c >= range.c0 && c <= range.c1;

  const move = useCallback(
    (dr: number, dc: number, extend = false) => {
      if (!rows.length || !cols.length) return;
      if (extend) setAnchor((a) => a ?? active);
      else setAnchor(null);
      setActive((p) => ({ r: Math.max(0, Math.min(rows.length - 1, p.r + dr)), c: Math.max(0, Math.min(cols.length - 1, p.c + dc)) }));
    },
    [rows.length, cols.length, active],
  );

  const startEdit = (pos: Pos, initial?: string) => {
    const row = rows[pos.r];
    const col = cols[pos.c];
    if (!row || !col) return;
    if (!canEdit(row, col)) {
      if (col.editor !== "readonly") feedback.info(row.status !== "draft" ? T.grid.locked : T.grid.notYours, { id: "de-readonly" });
      return;
    }
    if (col.editor === "boolean") {
      const cur = row.cells[col.id]?.value;
      const next = initial ? parseInput(col, initial) : { ok: true as const, value: cur === true ? false : true };
      if (next.ok) setValue(row.report_card_id, col.id, next.value, { immediate: true });
      return;
    }
    if (col.editor === "select" && initial) {
      const hit = (col.requirement.validation.options ?? []).find((o) => o.toLowerCase().startsWith(initial.toLowerCase()));
      setEditing({ pos, initial: hit ?? "" });
      return;
    }
    setEditing({ pos, initial });
  };

  const commit = (value: unknown, mv: CommitMove) => {
    const e = editing;
    setEditing(null);
    scroller.current?.focus();
    if (!e) return;
    const row = rows[e.pos.r];
    const col = cols[e.pos.c];
    if (row && col) setValue(row.report_card_id, col.id, value);
    if (mv === "down") move(1, 0);
    else if (mv === "right") move(0, 1);
    else if (mv === "left") move(0, -1);
  };

  const rangeEdits = (fn: (row: LearnerRow, col: GridColumn, r: number, c: number) => unknown | typeof SKIP) => {
    const edits: Array<{ cardId: number; colId: string; value: unknown }> = [];
    for (let r = range.r0; r <= range.r1; r++)
      for (let c = range.c0; c <= range.c1; c++) {
        const row = rows[r];
        const col = cols[c];
        if (!row || !col || !canEdit(row, col)) continue;
        const v = fn(row, col, r, c);
        if (v === SKIP || sameValue(row.cells[col.id]?.value, v)) continue;
        edits.push({ cardId: row.report_card_id, colId: col.id, value: v });
      }
    return edits;
  };

  const runBulk = async (edits: Array<{ cardId: number; colId: string; value: unknown }>, doneText: (n: number) => string) => {
    if (!edits.length) return;
    if (edits.length === 1) {
      setValue(edits[0].cardId, edits[0].colId, edits[0].value, { immediate: true });
      return;
    }
    const id = feedback.loading(T.grid.progress(0, edits.length));
    const out = await setMany(edits);
    if (out.errors.length) feedback.fail(id, T.bulk.errors(out.errors.length), { detail: out.errors[0]?.message });
    else feedback.done(id, doneText(out.saved), { undo: () => void out.undo().then(() => feedback.info(T.bulk.undone)) });
  };

  const fillDown = () => {
    const topRow = range.r0 === range.r1 ? range.r0 - 1 : range.r0;
    if (topRow < 0) return;
    const edits = rangeEdits((row, col, r, c) => (r === topRow ? SKIP : rows[topRow].cells[cols[c].id]?.value ?? null));
    void runBulk(edits, T.bulk.filled);
  };

  const clearRange = () => {
    const edits = rangeEdits((_row, col) => (col.editor === "readonly" ? SKIP : null));
    void runBulk(edits, T.bulk.cleared);
  };

  const copy = (data: DataTransfer | null) => {
    const out: string[][] = [];
    for (let r = range.r0; r <= range.r1; r++) {
      const line: string[] = [];
      for (let c = range.c0; c <= range.c1; c++) line.push(copyText(cols[c], rows[r]?.cells[cols[c].id]));
      out.push(line);
    }
    const text = toTsv(out);
    if (data) data.setData("text/plain", text);
    else void navigator.clipboard?.writeText(text).catch(() => undefined);
  };

  const planPaste = (text: string) => {
    const grid = parseTsv(text);
    if (!grid.length) {
      feedback.info(T.paste.empty);
      return;
    }
    const plan: PastePlan = { changes: [], invalid: [], skipped: 0 };
    // One value over a selected range fills the range (as in Excel).
    const single = grid.length === 1 && grid[0].length === 1;
    const h = single ? range.r1 - range.r0 + 1 : grid.length;
    const w = single ? range.c1 - range.c0 + 1 : Math.max(...grid.map((g) => g.length));
    const r0 = single ? range.r0 : active.r;
    const c0 = single ? range.c0 : active.c;
    for (let i = 0; i < h; i++)
      for (let j = 0; j < w; j++) {
        const raw = single ? grid[0][0] : grid[i]?.[j];
        if (raw === undefined) continue;
        const row = rows[r0 + i];
        const col = cols[c0 + j];
        if (!row || !col || !canEdit(row, col)) {
          plan.skipped++;
          continue;
        }
        const parsed = parseInput(col, raw);
        const name = row.name ?? `#${row.report_card_id}`;
        const cell = row.cells[col.id];
        // V22 in the preview too: an out-of-range or too-long value is listed as not valid, never as a change.
        const invalid = parsed.ok ? checkValue(col, parsed.value, cell) : parsed.error;
        if (!parsed.ok || invalid) {
          plan.invalid.push({ name, label: col.label, text: raw, error: invalid ?? "" });
          continue;
        }
        if (sameValue(cell?.value, parsed.value)) continue;
        plan.changes.push({ cardId: row.report_card_id, colId: col.id, name, label: col.label, from: displayValue(col, cell), to: parsed.value, toText: raw.trim() });
      }
    onPastePlan(plan);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (editing || e.target !== e.currentTarget) return;
    const meta = e.metaKey || e.ctrlKey;
    const row = rows[active.r];
    const col = cols[active.c];
    switch (e.key) {
      case "ArrowUp":
        e.preventDefault();
        move(meta ? -rows.length : -1, 0, e.shiftKey);
        return;
      case "ArrowDown":
        e.preventDefault();
        move(meta ? rows.length : 1, 0, e.shiftKey);
        return;
      case "ArrowLeft":
        e.preventDefault();
        move(0, meta ? -cols.length : -1, e.shiftKey);
        return;
      case "ArrowRight":
        e.preventDefault();
        move(0, meta ? cols.length : 1, e.shiftKey);
        return;
      case "Tab":
        e.preventDefault();
        if (e.shiftKey) {
          if (active.c > 0) move(0, -1);
          else if (active.r > 0) {
            setAnchor(null);
            setActive({ r: active.r - 1, c: cols.length - 1 });
          }
        } else if (active.c < cols.length - 1) move(0, 1);
        else if (active.r < rows.length - 1) {
          setAnchor(null);
          setActive({ r: active.r + 1, c: 0 });
        }
        return;
      case "Home":
        e.preventDefault();
        setAnchor(null);
        setActive((p) => ({ r: meta ? 0 : p.r, c: 0 }));
        return;
      case "End":
        e.preventDefault();
        setAnchor(null);
        setActive((p) => ({ r: meta ? rows.length - 1 : p.r, c: cols.length - 1 }));
        return;
      case "PageDown":
        e.preventDefault();
        move(10, 0, e.shiftKey);
        return;
      case "PageUp":
        e.preventDefault();
        move(-10, 0, e.shiftKey);
        return;
      case "Escape":
        setAnchor(null);
        return;
      case "Enter":
        e.preventDefault();
        if (!row || !col) return;
        if (col.editor === "longtext" && (e.shiftKey || meta)) onOpenDrawer(row.report_card_id, col.id);
        else startEdit(active);
        return;
      case "F2":
        e.preventDefault();
        startEdit(active);
        return;
      case "Delete":
      case "Backspace":
        e.preventDefault();
        clearRange();
        return;
      default:
        break;
    }
    if (meta && e.key.toLowerCase() === "d") {
      e.preventDefault();
      fillDown();
      return;
    }
    if (meta && e.key.toLowerCase() === "z" && !e.shiftKey) {
      e.preventDefault();
      if (row) undoRow(row.report_card_id);
      return;
    }
    if (meta && e.key.toLowerCase() === "c") {
      // The copy event fills the clipboard; this covers browsers that skip it on a div.
      return;
    }
    if (!meta && !e.altKey && e.key.length === 1) {
      e.preventDefault();
      startEdit(active, e.key === " " ? undefined : e.key);
    }
  };

  const spans = groupSpans(cols);
  const ariaRow = (r: number) => r + 3;

  return (
    <div
      ref={scroller}
      role="grid"
      tabIndex={0}
      aria-label={T.grid.caption(matrix?.cycle.class_name ?? "")}
      aria-rowcount={rows.length + 2}
      aria-colcount={cols.length + 1}
      aria-multiselectable="true"
      aria-activedescendant={rows.length && cols.length ? `de-cell-${active.r}-${active.c}` : undefined}
      onKeyDown={onKeyDown}
      onCopy={(e) => {
        if (editing) return;
        e.preventDefault();
        copy(e.clipboardData);
      }}
      onPaste={(e) => {
        if (editing) return;
        e.preventDefault();
        planPaste(e.clipboardData.getData("text/plain"));
      }}
      className="relative h-full overflow-auto overscroll-contain rounded-3xl border border-gray-200 bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 dark:border-panel-line dark:bg-panel-dark"
      style={{ scrollPaddingTop: GROUP_ROW_PX + 44, scrollPaddingLeft: FIRST_COL_PX }}
    >
      <table className="border-separate border-spacing-0 text-[13px]">
        <thead>
          <tr role="row" aria-rowindex={1}>
            <th
              rowSpan={2}
              scope="col"
              className="sticky left-0 top-0 z-20 border-b border-r border-gray-200 bg-gray-50 px-3 text-left text-xs font-semibold text-text-secondary-light dark:border-panel-line dark:bg-panel-raised dark:text-text-secondary-dark"
              style={{ minWidth: FIRST_COL_PX, width: FIRST_COL_PX }}
            >
              {T.learner}
            </th>
            {spans.map((s, i) => (
              <th
                key={`${s.group}-${i}`}
                colSpan={s.span}
                scope="colgroup"
                className="sticky top-0 z-10 border-b border-r border-gray-200 bg-gray-50 px-2 text-left text-[10px] font-semibold uppercase tracking-wide text-text-secondary-light dark:border-panel-line dark:bg-panel-raised dark:text-text-secondary-dark"
                style={{ height: GROUP_ROW_PX }}
              >
                {T.groups[s.group]}
              </th>
            ))}
          </tr>
          <tr role="row" aria-rowindex={2}>
            {cols.map((col, c) => {
              const missing = missingByCol.get(col.id) ?? 0;
              const bulkable = col.editor !== "readonly" && col.editor !== "longtext" && col.editor !== "attributes";
              const draftable = aiAllowed && col.editor === "longtext";
              return (
                <th
                  key={col.id}
                  role="columnheader"
                  scope="col"
                  aria-colindex={c + 2}
                  className={`sticky z-10 border-b border-r border-gray-200 bg-gray-50 px-2 py-1.5 text-left align-bottom text-xs font-medium text-text-primary-light dark:border-panel-line dark:bg-panel-raised dark:text-text-primary-dark ${
                    c >= range.c0 && c <= range.c1 ? "bg-blue-50 dark:bg-blue-500/10" : ""
                  }`}
                  style={{ top: GROUP_ROW_PX, minWidth: col.width, maxWidth: col.width, width: col.width }}
                >
                  <span className="flex items-start gap-1">
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 leading-tight" title={col.label}>
                        {col.short}
                      </span>
                      <span className={`mt-0.5 block text-[10px] font-normal ${missing ? "text-amber-700 dark:text-amber-300" : "text-text-secondary-light dark:text-text-secondary-dark"}`}>
                        {col.requirement.required ? (missing ? T.completeness.missing(missing) : T.states.complete) : T.states.optional}
                      </span>
                    </span>
                    <RequirementTip requirement={col.requirement} title={col.label} className="mt-0.5" />
                    {bulkable || draftable ? (
                      <span className="relative">
                        <button
                          type="button"
                          tabIndex={-1}
                          aria-label={`${col.label}: more`}
                          aria-haspopup="menu"
                          aria-expanded={menu === col.id}
                          onClick={() => setMenu((m) => (m === col.id ? null : col.id))}
                          className="grid h-5 w-5 place-items-center rounded-full text-gray-400 hover:bg-gray-200 hover:text-gray-700 dark:hover:bg-white/10 dark:hover:text-gray-200"
                        >
                          <MoreHorizontal className="h-3.5 w-3.5" />
                        </button>
                        {menu === col.id ? (
                          <span
                            role="menu"
                            className="absolute right-0 top-6 z-40 flex w-44 flex-col rounded-2xl border border-gray-200 bg-white p-1 dark:border-panel-line dark:bg-panel-raised"
                            onMouseLeave={() => setMenu(null)}
                          >
                            {bulkable ? (
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setMenu(null);
                                  onApplyAll(col);
                                }}
                                className="flex items-center gap-2 rounded-full px-3 py-1.5 text-left text-xs hover:bg-gray-100 dark:hover:bg-white/5"
                              >
                                <Wand2 className="h-3.5 w-3.5" /> {T.grid.applyAll}
                              </button>
                            ) : null}
                            {draftable ? (
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setMenu(null);
                                  onAiDraftColumn(col);
                                }}
                                className="flex items-center gap-2 rounded-full px-3 py-1.5 text-left text-xs hover:bg-gray-100 dark:hover:bg-white/5"
                              >
                                <Sparkles className="h-3.5 w-3.5" /> {T.toolbar.aiDraft}
                              </button>
                            ) : null}
                          </span>
                        ) : null}
                      </span>
                    ) : null}
                  </span>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, r) => {
            const locked = row.status !== "draft";
            const activeRow = r === active.r;
            return (
              <tr key={row.report_card_id} role="row" aria-rowindex={ariaRow(r)} className="group">
                <th
                  scope="row"
                  className={`sticky left-0 z-[5] border-b border-r border-gray-100 px-3 py-1.5 text-left font-normal dark:border-white/5 ${
                    activeRow ? "bg-blue-50 dark:bg-[#0e1626]" : "bg-white group-hover:bg-gray-50 dark:bg-panel-dark dark:group-hover:bg-panel-raised"
                  }`}
                  style={{ minWidth: FIRST_COL_PX, width: FIRST_COL_PX }}
                >
                  <span className="flex items-center gap-2">
                    <CompletenessRing complete={row.complete} required={row.required} size={22} label={false} severity={matrix?.cycle.severity} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-text-primary-light dark:text-text-primary-dark">{row.name ?? `#${row.report_card_id}`}</span>
                      <span className="block truncate text-[11px] text-text-secondary-light dark:text-text-secondary-dark">
                        {row.registration_number ?? "—"} · {T.completeness.ring(row.complete, row.required)}
                      </span>
                    </span>
                    {locked ? <Lock className="h-3.5 w-3.5 flex-none text-gray-400" aria-label={T.grid.locked} /> : null}
                    {canUndoRow(row.report_card_id) ? (
                      <button
                        type="button"
                        tabIndex={-1}
                        onClick={() => undoRow(row.report_card_id)}
                        aria-label={T.grid.undoRow}
                        title={T.grid.undoRow}
                        className="grid h-6 w-6 flex-none place-items-center rounded-full text-gray-400 opacity-0 transition-opacity hover:bg-gray-200 hover:text-gray-700 focus-visible:opacity-100 group-hover:opacity-100 dark:hover:bg-white/10 dark:hover:text-gray-200"
                      >
                        <Undo2 className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                  </span>
                </th>
                {cols.map((col, c) => {
                  const cell = row.cells[col.id];
                  const isActive = activeRow && c === active.c;
                  const sel = inRange(r, c);
                  const editable = canEdit(row, col);
                  const isEditing = editing?.pos.r === r && editing.pos.c === c;
                  // The refusal reason is only a tooltip on screen; screen readers get it in the cell's name.
                  const ui = cellUi[`${row.report_card_id}|${col.id}`];
                  const cellError = ui?.status === "error" ? ui.message : cell?.state === "invalid" ? cell.error : null;
                  return (
                    <td
                      key={col.id}
                      id={`de-cell-${r}-${c}`}
                      role="gridcell"
                      aria-colindex={c + 2}
                      aria-selected={sel}
                      aria-readonly={!editable}
                      aria-invalid={cellError ? true : undefined}
                      aria-label={`${row.name ?? ""}, ${col.label}: ${displayValue(col, cell) || T.states[cell?.state ?? "optional"]}${cellError ? `. ${cellError}` : ""}`}
                      data-cell={`${r}:${c}`}
                      onMouseDown={(e) => {
                        if (isEditing) return;
                        // Commit an open editor elsewhere before moving (its blur saves it).
                        if (editing) (document.activeElement as HTMLElement | null)?.blur();
                        e.preventDefault();
                        scroller.current?.focus();
                        if (e.shiftKey) setAnchor((a) => a ?? active);
                        else setAnchor(null);
                        setActive({ r, c });
                      }}
                      onClick={() => {
                        if (isEditing || !cell || !editable) return;
                        // A missing required cell opens straight away: one click to "Add".
                        if (!editText(cell) && cell.required && (cell.state === "missing" || cell.state === "invalid")) {
                          if (col.editor === "longtext") onOpenDrawer(row.report_card_id, col.id);
                          else startEdit({ r, c });
                        }
                      }}
                      onDoubleClick={() => {
                        if (col.editor === "longtext") onOpenDrawer(row.report_card_id, col.id);
                        else startEdit({ r, c });
                      }}
                      className={`relative border-b border-r border-gray-100 px-2 py-1.5 align-top dark:border-white/5 ${
                        sel ? "bg-blue-50 dark:bg-blue-500/10" : locked ? "bg-gray-50/60 dark:bg-white/[0.02]" : "bg-white dark:bg-panel-dark"
                      } ${isActive ? "outline outline-2 -outline-offset-2 outline-blue-500" : ""} ${editable ? "cursor-cell" : "cursor-default"}`}
                      style={{ minWidth: col.width, maxWidth: col.width, width: col.width }}
                    >
                      <GridCell
                        cardId={row.report_card_id}
                        col={col}
                        cell={cell}
                        ui={cellUi[`${row.report_card_id}|${col.id}`]}
                        editable={editable}
                        duplicate={duplicates.has(`${row.report_card_id}|${col.id}`) || (!!cell?.warnings?.length && col.requirement.kind === "subject_comment")}
                        onRetry={retryCell}
                      />
                      {isEditing && cell ? <CellEditor col={col} cell={cell} initial={editing.initial} onCommit={commit} onCancel={() => { setEditing(null); scroller.current?.focus(); }} /> : null}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

