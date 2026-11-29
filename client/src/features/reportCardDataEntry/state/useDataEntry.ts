/**
 * The data-entry controller for one report cycle (plan 11.2): loads the
 * requirement matrix, applies edits optimistically, autosaves each card
 * (600 ms debounce, one PATCH per card with its etag as If-Match), keeps a
 * per-cell saving / saved / error state, handles conflicts, locked cards
 * and invalid values, row undo, bulk edits, AI drafts and waivers.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Requirement } from "../../../vendor/report-card-engine";
import { StudioApiError, toStudioError } from "../../reportCardStudio/api/errors";
import { dataEntryApi } from "../api/dataEntryApi";
import type { Cell, CellChange, CommentTone, LearnerRow, RequirementsMatrix } from "../api/types";
import { buildColumns, type GridColumn } from "../model/columns";
import { checkValue, isEmpty, recount, sameValue, stateAfterEdit, totalsOf } from "../model/values";
import { DE_STRINGS as T } from "../strings";
import { feedback } from "../ui/feedback";

export const SAVE_DEBOUNCE_MS = 600;
export const RETRY_DELAYS_MS = [2000, 5000, 15000];
const SAVED_TICK_MS = 1000;
const UNDO_DEPTH = 20;
const UNDO_MERGE_MS = 3000;
const AI_CONCURRENCY = 2;

export type CellUiStatus = "saving" | "saved" | "error" | "drafting";

export interface CellUi {
  status: CellUiStatus;
  message?: string;
  /** The change to resend on Retry. */
  retry?: CellChange;
}

export interface Edit {
  cardId: number;
  colId: string;
  value: unknown;
  approve?: boolean;
}

export interface BulkOutcome {
  saved: number;
  errors: Array<{ cardId: number; colId: string; message: string }>;
  /** Puts back the values from before the bulk edit. */
  undo: () => Promise<BulkOutcome>;
}

interface UndoEntry {
  at: number;
  changes: Array<{ colId: string; before: unknown; after: unknown }>;
}

interface Pending {
  change: CellChange;
  /** The server value this edit started from (conflict detection). */
  base: unknown;
}

export type LoadStatus = "loading" | "ready" | "error" | "disabled";

const uiKey = (cardId: number, colId: string) => `${cardId}|${colId}`;

/** Server cells merged into a row, keeping local edits that are not sent yet. */
function mergeServerCells(row: LearnerRow, server: Record<string, Cell>, keepLocal: Set<string>): Record<string, Cell> {
  const out: Record<string, Cell> = { ...row.cells };
  for (const [k, cell] of Object.entries(server)) {
    if (keepLocal.has(k)) continue;
    // AI-draft and conflict payloads are read without the caller's rights: keep ours.
    out[k] = { ...cell, editable: row.cells[k]?.editable ?? cell.editable };
  }
  return out;
}

export function useDataEntry(cycleId: number | null | undefined, classGroupId?: number | null) {
  const [status, setStatus] = useState<LoadStatus>("loading");
  const [matrix, setMatrix] = useState<RequirementsMatrix | null>(null);
  const [rows, setRowsState] = useState<LearnerRow[]>([]);
  const [error, setError] = useState<StudioApiError | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [cellUi, setCellUi] = useState<Record<string, CellUi>>({});
  const [undoVersion, setUndoVersion] = useState(0);

  const rowsRef = useRef<LearnerRow[]>([]);
  const colsRef = useRef<Map<string, GridColumn>>(new Map());
  const reqsRef = useRef<Requirement[]>([]);
  const pending = useRef(new Map<number, Map<string, Pending>>());
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  const inFlight = useRef(new Map<number, Promise<void>>());
  const again = useRef(new Set<number>());
  const attempts = useRef(new Map<number, number>());
  const undoStacks = useRef(new Map<number, UndoEntry[]>());
  const tickTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const live = useRef(true);
  const loadRef = useRef<((mode: "initial" | "refresh") => Promise<void>) | null>(null);
  const meRef = useRef<{ user_id: number; approver: boolean }>({ user_id: 0, approver: false });

  const columns = useMemo(() => (matrix ? buildColumns(matrix) : []), [matrix]);
  useEffect(() => {
    colsRef.current = new Map(columns.map((c) => [c.id, c]));
  }, [columns]);

  const setRows = useCallback((fn: (rows: LearnerRow[]) => LearnerRow[]) => {
    rowsRef.current = fn(rowsRef.current);
    setRowsState(rowsRef.current);
  }, []);

  const updateRow = useCallback(
    (cardId: number, fn: (row: LearnerRow) => LearnerRow) => setRows((rs) => rs.map((r) => (r.report_card_id === cardId ? recount(fn(r), reqsRef.current) : r))),
    [setRows],
  );

  const uiRef = useRef<Record<string, CellUi>>({});
  const setUi = useCallback((entries: Array<[string, CellUi | null]>) => {
    const next = { ...uiRef.current };
    for (const [k, v] of entries) {
      if (v) next[k] = v;
      else delete next[k];
    }
    uiRef.current = next;
    setCellUi(next);
  }, []);

  const tick = useCallback(
    (keys: string[]) => {
      setUi(keys.map((k) => [k, { status: "saved" }]));
      for (const k of keys) {
        const old = tickTimers.current.get(k);
        if (old) clearTimeout(old);
        tickTimers.current.set(
          k,
          setTimeout(() => {
            tickTimers.current.delete(k);
            if (uiRef.current[k]?.status === "saved") setUi([[k, null]]);
          }, SAVED_TICK_MS),
        );
      }
    },
    [setUi],
  );

  // ─── loading ──────────────────────────────────────────────────────────────

  const load = useCallback(
    async (mode: "initial" | "refresh" = "initial") => {
      if (!cycleId) return;
      if (mode === "refresh") setRefreshing(true);
      else setStatus("loading");
      try {
        const m = await dataEntryApi.requirements(cycleId, classGroupId);
        if (!live.current) return;
        reqsRef.current = m.requirements;
        meRef.current = m.me;
        // Keep local values that are still waiting to be saved.
        const learners = m.learners.map((l) => {
          const p = pending.current.get(l.report_card_id);
          if (!p?.size) return l;
          const cells = { ...l.cells };
          for (const [k, pe] of p) if (cells[k]) cells[k] = { ...cells[k], value: pe.change.value };
          return recount({ ...l, cells }, m.requirements);
        });
        rowsRef.current = learners;
        setRowsState(learners);
        setMatrix(m);
        setError(null);
        setStatus("ready");
      } catch (e) {
        const err = toStudioError(e);
        if (!live.current) return;
        if (err.code === "FEATURE_DISABLED") {
          setStatus("disabled");
          return;
        }
        setError(err);
        if (mode === "refresh") feedback.error(err.message, { id: "de-load", actionLabel: T.errors.retry, onAction: () => void load("refresh") });
        else setStatus("error");
      } finally {
        if (live.current) setRefreshing(false);
      }
    },
    [cycleId, classGroupId],
  );

  useEffect(() => {
    loadRef.current = load;
    live.current = true;
    void load("initial");
    return () => {
      live.current = false;
    };
  }, [load]);

  // ─── saving ───────────────────────────────────────────────────────────────

  const flush = useCallback(
    (cardId: number): Promise<void> => {
      const timer = timers.current.get(cardId);
      if (timer) {
        clearTimeout(timer);
        timers.current.delete(cardId);
      }
      const running = inFlight.current.get(cardId);
      if (running) {
        again.current.add(cardId);
        return running;
      }
      const batch = pending.current.get(cardId);
      if (!batch?.size) return Promise.resolve();
      pending.current.delete(cardId);
      const entries = [...batch.entries()];
      setUi(entries.map(([k]) => [uiKey(cardId, k), { status: "saving" }]));

      const run = (async () => {
        const row = rowsRef.current.find((r) => r.report_card_id === cardId);
        try {
          const res = await dataEntryApi.patchInputs(
            cardId,
            entries.map(([, p]) => p.change),
            row?.etag ?? null,
          );
          attempts.current.delete(cardId);
          const failed = new Map(res.errors.map((e) => [e.subject_id ? `${e.key.split(":")[0]}:${e.subject_id}` : e.key, e]));
          const stillLocal = new Set([...(pending.current.get(cardId)?.keys() ?? []), ...failed.keys()]);
          updateRow(cardId, (r) => {
            const cells = mergeServerCells(r, res.cells, stillLocal);
            for (const [k, e] of failed) if (cells[k]) cells[k] = { ...cells[k], state: "invalid", error: e.message };
            return { ...r, etag: res.etag, cells };
          });
          const savedKeys = entries.map(([k]) => k).filter((k) => !failed.has(k));
          tick(savedKeys.map((k) => uiKey(cardId, k)));
          // Class-level fields are written to every card of the cycle: reload to show them (and their etags).
          if (savedKeys.some((k) => String(colsRef.current.get(k)?.requirement.level ?? "").startsWith("class_"))) void loadRef.current?.("refresh");
          if (failed.size) {
            setUi([...failed].map(([k, e]) => [uiKey(cardId, k), { status: "error", message: e.message, retry: batch.get(k)?.change }]));
            const name = row?.name ?? "";
            feedback.error(T.save.rowErrors(name, failed.size), { id: `de-save-${cardId}`, detail: [...failed.values()][0]?.message });
          }
        } catch (e) {
          const err = toStudioError(e);
          await handleSaveError(cardId, entries, err);
        } finally {
          inFlight.current.delete(cardId);
          // Rerun at once when asked; otherwise newer edits wait for their own debounce or retry timer.
          const rerun = again.current.delete(cardId);
          if (rerun || (pending.current.get(cardId)?.size && !timers.current.has(cardId))) void flush(cardId);
        }
      })();
      inFlight.current.set(cardId, run);
      return run;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [setUi, tick, updateRow],
  );

  const queue = useCallback((cardId: number, colId: string, change: CellChange, base: unknown) => {
    const map = pending.current.get(cardId) ?? new Map<string, Pending>();
    const prev = map.get(colId);
    map.set(colId, { change, base: prev ? prev.base : base });
    pending.current.set(cardId, map);
  }, []);

  const schedule = useCallback(
    (cardId: number, delay = SAVE_DEBOUNCE_MS) => {
      const old = timers.current.get(cardId);
      if (old) clearTimeout(old);
      timers.current.set(
        cardId,
        setTimeout(() => {
          timers.current.delete(cardId);
          void flush(cardId);
        }, delay),
      );
    },
    [flush],
  );

  async function handleSaveError(cardId: number, entries: Array<[string, Pending]>, err: StudioApiError) {
    const details = (err.details ?? {}) as { etag?: string; cells?: Record<string, Cell>; errors?: Array<{ key: string; subject_id: number | null; message: string }> };
    if (err.code === "CONFLICT" && details.etag) {
      // Someone saved this learner since we loaded it. Resend what they did not touch.
      const server = details.cells ?? {};
      const conflicts: Array<[string, Pending]> = [];
      for (const [k, p] of entries) {
        if (!sameValue(server[k]?.value, p.base)) conflicts.push([k, p]);
        // A newer edit of the same cell is already queued: it wins.
        else if (!pending.current.get(cardId)?.has(k)) queue(cardId, k, p.change, server[k]?.value);
      }
      const keep = new Set([...(pending.current.get(cardId)?.keys() ?? [])]);
      updateRow(cardId, (r) => ({ ...r, etag: details.etag!, cells: mergeServerCells(r, server, keep) }));
      if (conflicts.length) {
        setUi(conflicts.map(([k, p]) => [uiKey(cardId, k), { status: "error", message: T.save.conflict, retry: p.change }]));
        feedback.warn(T.save.conflict, { id: `de-conflict-${cardId}` });
      }
      const n = (attempts.current.get(cardId) ?? 0) + 1;
      attempts.current.set(cardId, n);
      const resend = pending.current.get(cardId);
      if (resend?.size && n <= 2) again.current.add(cardId);
      else if (resend?.size) {
        // Still conflicting after two resends: stop and let the person retry.
        pending.current.delete(cardId);
        attempts.current.delete(cardId);
        setUi([...resend].map(([k, p]) => [uiKey(cardId, k), { status: "error", message: T.save.conflict, retry: p.change }]));
      }
      return;
    }
    if (err.code === "CARD_LOCKED") {
      updateRow(cardId, (r) => ({ ...r, cells: Object.fromEntries(Object.entries(r.cells).map(([k, c]) => [k, { ...c, editable: false }])) }));
      setUi(entries.map(([k, p]) => [uiKey(cardId, k), { status: "error", message: T.save.locked, retry: p.change }]));
      feedback.error(T.save.locked, { id: `de-locked-${cardId}` });
      return;
    }
    if (err.code === "INVALID_VALUES" && Array.isArray(details.errors)) {
      if (details.etag) updateRow(cardId, (r) => ({ ...r, etag: details.etag! }));
      const byKey = new Map(details.errors.map((e) => [e.subject_id ? `${e.key.split(":")[0]}:${e.subject_id}` : e.key, e.message]));
      setUi(entries.map(([k, p]) => [uiKey(cardId, k), { status: "error", message: byKey.get(k) ?? err.message, retry: p.change }]));
      updateRow(cardId, (r) => {
        const cells = { ...r.cells };
        for (const [k, msg] of byKey) if (cells[k]) cells[k] = { ...cells[k], state: "invalid", error: msg };
        return { ...r, cells };
      });
      feedback.error(err.message, { id: `de-save-${cardId}` });
      return;
    }
    if (err.transient) {
      const n = attempts.current.get(cardId) ?? 0;
      if (n < RETRY_DELAYS_MS.length) {
        attempts.current.set(cardId, n + 1);
        // Requeue unless a newer edit of the same cell is already waiting.
        for (const [k, p] of entries) if (!pending.current.get(cardId)?.has(k)) queue(cardId, k, p.change, p.base);
        setUi(entries.map(([k, p]) => [uiKey(cardId, k), { status: "saving", message: T.save.retrying, retry: p.change }]));
        schedule(cardId, RETRY_DELAYS_MS[n]);
        return;
      }
      attempts.current.delete(cardId);
      setUi(entries.map(([k, p]) => [uiKey(cardId, k), { status: "error", message: T.save.offline, retry: p.change }]));
      feedback.error(T.save.offline, { id: "de-offline", actionLabel: T.grid.retry, onAction: () => retryAll() });
      return;
    }
    setUi(entries.map(([k, p]) => [uiKey(cardId, k), { status: "error", message: err.message, retry: p.change }]));
    feedback.error(err.message, { id: `de-save-${cardId}` });
  }

  // ─── edits ────────────────────────────────────────────────────────────────

  const pushUndo = useCallback((cardId: number, colId: string, before: unknown, after: unknown) => {
    const stack = undoStacks.current.get(cardId) ?? [];
    const last = stack[stack.length - 1];
    const now = Date.now();
    if (last && now - last.at < UNDO_MERGE_MS && last.changes.length === 1 && last.changes[0].colId === colId) {
      last.changes[0].after = after;
      last.at = now;
    } else {
      stack.push({ at: now, changes: [{ colId, before, after }] });
      if (stack.length > UNDO_DEPTH) stack.shift();
    }
    undoStacks.current.set(cardId, stack);
    setUndoVersion((v) => v + 1);
  }, []);

  /** Apply locally and queue. Returns the V22 message when the value is not valid (then nothing is sent). */
  const applyEdit = useCallback(
    (edit: Edit, opts: { record?: boolean } = {}): string | null => {
      const col = colsRef.current.get(edit.colId);
      const row = rowsRef.current.find((r) => r.report_card_id === edit.cardId);
      const cell = row?.cells[edit.colId];
      if (!col || !row || !cell) return T.errors.generic;
      if (!cell.editable) return T.grid.notYours;
      const value = typeof edit.value === "string" ? edit.value.replace(/\r/g, "") : edit.value;
      const before = cell.value;
      const queued = pending.current.get(edit.cardId)?.has(edit.colId);
      // Committing the same value is a no-op (an AI draft stays a draft unless approved).
      if (sameValue(before, value) && !edit.approve && !queued && uiRef.current[uiKey(edit.cardId, edit.colId)]?.status !== "error") return null;
      const msg = checkValue(col, value, cell);
      updateRow(edit.cardId, (r) => ({
        ...r,
        cells: { ...r.cells, [edit.colId]: { ...cell, value, state: msg ? "invalid" : stateAfterEdit(col, cell, value), error: msg } },
      }));
      if (opts.record !== false && !sameValue(before, value)) pushUndo(edit.cardId, edit.colId, before, value);
      if (msg) {
        // Drop any queued save of this cell: the invalid value stays on screen only.
        pending.current.get(edit.cardId)?.delete(edit.colId);
        setUi([[uiKey(edit.cardId, edit.colId), { status: "error", message: T.save.invalidNotSent(msg) }]]);
        return msg;
      }
      queue(edit.cardId, edit.colId, { key: edit.colId, subject_id: col.subjectId, value: isEmpty(value) ? null : value, approve: edit.approve || undefined }, before);
      return null;
    },
    [pushUndo, queue, setUi, updateRow],
  );

  /** One cell, autosaved after the debounce. */
  const setValue = useCallback(
    (cardId: number, colId: string, value: unknown, opts: { record?: boolean; immediate?: boolean } = {}): string | null => {
      const msg = applyEdit({ cardId, colId, value }, opts);
      if (!msg) {
        if (opts.immediate) void flush(cardId);
        else schedule(cardId);
      }
      return msg;
    },
    [applyEdit, flush, schedule],
  );

  /** Many cells at once (paste, fill down, apply to all, approve, import undo): saved now, one PATCH per card. */
  const setMany = useCallback(
    async (edits: Edit[], opts: { record?: boolean } = {}): Promise<BulkOutcome> => {
      const befores: Edit[] = [];
      const errors: BulkOutcome["errors"] = [];
      const cards = new Set<number>();
      // The value each touched cell had before the bulk edit, refused ones included:
      // row undo must put those back too (never clear them with null).
      const original = new Map<string, unknown>();
      for (const e of edits) {
        const before = rowsRef.current.find((r) => r.report_card_id === e.cardId)?.cells[e.colId]?.value;
        if (!original.has(uiKey(e.cardId, e.colId))) original.set(uiKey(e.cardId, e.colId), before ?? null);
        const msg = applyEdit(e, { record: false });
        if (msg) errors.push({ cardId: e.cardId, colId: e.colId, message: msg });
        else {
          befores.push({ cardId: e.cardId, colId: e.colId, value: before ?? null });
          cards.add(e.cardId);
        }
      }
      if (opts.record !== false) {
        // One row-undo entry per card for the bulk edit.
        for (const id of cards) {
          const changes = edits.filter((e) => e.cardId === id).map((e) => ({ colId: e.colId, before: original.get(uiKey(id, e.colId)) ?? null, after: e.value }));
          const stack = undoStacks.current.get(id) ?? [];
          stack.push({ at: 0, changes });
          if (stack.length > UNDO_DEPTH) stack.shift();
          undoStacks.current.set(id, stack);
        }
        setUndoVersion((v) => v + 1);
      }
      await Promise.all([...cards].map((id) => flush(id)));
      // Wait for follow-up saves (conflict resends).
      await Promise.all([...cards].map((id) => inFlight.current.get(id) ?? Promise.resolve()));
      for (const e of edits) {
        const u = uiRef.current[uiKey(e.cardId, e.colId)];
        if (u?.status === "error" && !errors.some((x) => x.cardId === e.cardId && x.colId === e.colId)) errors.push({ cardId: e.cardId, colId: e.colId, message: u.message ?? T.save.failed });
      }
      const saved = befores.length - errors.filter((x) => befores.some((b) => b.cardId === x.cardId && b.colId === x.colId)).length;
      return { saved, errors, undo: () => setMany(befores, { record: false }) };
    },
    [applyEdit, flush],
  );

  const retryCell = useCallback(
    (cardId: number, colId: string) => {
      const u = uiRef.current[uiKey(cardId, colId)];
      const row = rowsRef.current.find((r) => r.report_card_id === cardId);
      const cell = row?.cells[colId];
      const change = u?.retry ?? (cell ? { key: colId, subject_id: cell.subject_id, value: cell.value } : null);
      if (!change || !cell) return;
      if (u?.retry && !sameValue(cell.value, u.retry.value)) {
        updateRow(cardId, (r) => ({ ...r, cells: { ...r.cells, [colId]: { ...cell, value: u.retry!.value } } }));
      }
      queue(cardId, colId, change, cell.value);
      attempts.current.delete(cardId);
      void flush(cardId);
    },
    [flush, queue, updateRow],
  );

  const retryAll = useCallback(() => {
    for (const [k, u] of Object.entries(uiRef.current)) {
      if (u.status !== "error" || !u.retry) continue;
      const [card, ...rest] = k.split("|");
      const cardId = Number(card);
      const colId = rest.join("|");
      queue(cardId, colId, u.retry, rowsRef.current.find((r) => r.report_card_id === cardId)?.cells[colId]?.value);
    }
    for (const id of [...pending.current.keys()]) {
      attempts.current.delete(id);
      void flush(id);
    }
  }, [flush, queue]);

  const canUndoRow = useCallback((cardId: number) => (undoStacks.current.get(cardId)?.length ?? 0) > 0, []);

  const undoRow = useCallback(
    (cardId: number): boolean => {
      const stack = undoStacks.current.get(cardId);
      const entry = stack?.pop();
      if (!entry) {
        feedback.info(T.bulk.nothingToUndo, { id: "de-undo-none" });
        return false;
      }
      setUndoVersion((v) => v + 1);
      for (const c of entry.changes) applyEdit({ cardId, colId: c.colId, value: c.before }, { record: false });
      void flush(cardId);
      const name = rowsRef.current.find((r) => r.report_card_id === cardId)?.name ?? "";
      feedback.info(T.bulk.rowUndone(name), { id: `de-undo-${cardId}` });
      return true;
    },
    [applyEdit, flush],
  );

  const flushAll = useCallback(async () => {
    await Promise.all([...pending.current.keys()].map((id) => flush(id)));
    await Promise.all([...inFlight.current.values()]);
  }, [flush]);

  const hasUnsaved = useCallback(() => [...pending.current.values()].some((m) => m.size > 0) || inFlight.current.size > 0, []);

  // Warn before leaving with unsaved cells; send them when the view unmounts.
  useEffect(() => {
    const before = (e: BeforeUnloadEvent) => {
      if (!hasUnsaved()) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", before);
    const timerMap = timers.current;
    const ticks = tickTimers.current;
    return () => {
      window.removeEventListener("beforeunload", before);
      for (const t of ticks.values()) clearTimeout(t);
      for (const [id, t] of timerMap) {
        clearTimeout(t);
        void flush(id);
      }
    };
  }, [flush, hasUnsaved]);

  // ─── AI drafts ────────────────────────────────────────────────────────────

  const aiDraft = useCallback(
    async (targets: Array<{ cardId: number; colId: string }>, tone?: CommentTone, onProgress?: (done: number, total: number) => void) => {
      const byCard = new Map<number, string[]>();
      for (const t of targets) byCard.set(t.cardId, [...(byCard.get(t.cardId) ?? []), t.colId]);
      setUi(targets.map((t) => [uiKey(t.cardId, t.colId), { status: "drafting" }]));
      const result = { drafted: 0, failed: [] as string[], skipped: [] as string[], stopped: null as StudioApiError | null };
      const queueIds = [...byCard.keys()];
      let done = 0;
      const worker = async () => {
        while (queueIds.length && !result.stopped) {
          const cardId = queueIds.shift()!;
          const cols = byCard.get(cardId)!;
          await flush(cardId);
          try {
            const res = await dataEntryApi.aiDraft(
              cardId,
              cols.map((id) => ({ key: colsRef.current.get(id)?.requirement.key ?? id, subject_id: colsRef.current.get(id)?.subjectId ?? null })),
              tone,
            );
            result.drafted += res.drafted.length;
            result.failed.push(...res.failed.map((f) => f.reason));
            result.skipped.push(...res.skipped.map((s) => s.reason));
            if (res.cells) {
              const keep = new Set(pending.current.get(cardId)?.keys() ?? []);
              updateRow(cardId, (r) => ({ ...r, etag: res.etag ?? r.etag, cells: mergeServerCells(r, res.cells!, keep) }));
            }
          } catch (e) {
            const err = toStudioError(e);
            if (err.code === "AI_DISABLED" || err.status === 403 || err.status === 429) result.stopped = err;
            else result.failed.push(err.message);
          } finally {
            setUi(cols.map((id) => [uiKey(cardId, id), null]));
            done++;
            onProgress?.(done, byCard.size);
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(AI_CONCURRENCY, byCard.size) }, worker));
      if (result.stopped) setUi(targets.map((t) => [uiKey(t.cardId, t.colId), null]));
      return result;
    },
    [flush, setUi, updateRow],
  );

  // ─── waivers ──────────────────────────────────────────────────────────────

  const waive = useCallback(
    async (cardId: number, colId: string, reason: string) => {
      const col = colsRef.current.get(colId);
      if (!col) throw new StudioApiError("NOT_FOUND", T.errors.generic);
      const res = await dataEntryApi.waive(cardId, { requirement_key: col.requirement.key, subject_id: col.subjectId, reason });
      updateRow(cardId, (r) => {
        const cell = r.cells[colId];
        if (!cell) return r;
        return { ...r, cells: { ...r.cells, [colId]: { ...cell, state: "waived", waiver: { id: res.id, reason: res.reason, by: res.created_by, at: res.created_at } } } };
      });
      return res;
    },
    [updateRow],
  );

  const unwaive = useCallback(
    async (cardId: number, colId: string) => {
      const row = rowsRef.current.find((r) => r.report_card_id === cardId);
      const cell = row?.cells[colId];
      const col = colsRef.current.get(colId);
      if (!cell?.waiver || !col) return;
      await dataEntryApi.unwaive(cardId, cell.waiver.id);
      updateRow(cardId, (r) => {
        const c = r.cells[colId];
        const cleared = { ...c, waiver: null };
        return { ...r, cells: { ...r.cells, [colId]: { ...cleared, state: c.source === "ai_draft" && c.state === "waived" ? "draft" : stateAfterEdit(col, cleared, c.value) } } };
      });
    },
    [updateRow],
  );

  const totals = useMemo(() => totalsOf(rows), [rows]);

  return {
    cycleId: cycleId ?? null,
    status,
    matrix,
    rows,
    columns,
    error,
    refreshing,
    totals,
    me: matrix?.me ?? meRef.current,
    cellUi,
    undoVersion,
    reload: () => load(matrix ? "refresh" : "initial"),
    setValue,
    setMany,
    retryCell,
    retryAll,
    undoRow,
    canUndoRow,
    flush,
    flushAll,
    hasUnsaved,
    aiDraft,
    waive,
    unwaive,
  };
}

export type DataEntryController = ReturnType<typeof useDataEntry>;
