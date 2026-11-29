/**
 * The school's programmes, grades and classes with the card each class
 * resolves to and whether it has an open report cycle this term. Built from
 * GET /coverage (placement + resolution) joined with GET /report-cycles
 * (names and cycle progress). One shared load per session, refreshed after
 * bindings change, so the page and its dialogs never fetch it twice.
 */
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useAuth } from "../../../contexts/AuthContext";
import { toStudioError } from "../api/errors";
import { managerApi } from "./api";
import type { BindingScope, CoverageRow, CycleClass } from "./types";
import { MANAGER_STRINGS as M } from "./strings";

export interface DirClass {
  id: number;
  name: string;
  gradeId: number | null;
  gradeName: string | null;
  programId: number | null;
  programName: string | null;
  students: number;
  openCycle: boolean;
  template: { id: number; name: string; version: number | null; via: BindingScope | null } | null;
}

export interface DirGroup {
  id: number;
  name: string;
  classIds: number[];
  programId?: number | null;
}

export interface Directory {
  classes: DirClass[];
  programmes: DirGroup[];
  grades: DirGroup[];
  uncovered: number;
  /** Names come from the report cycles of this term; false when that call failed. */
  named: boolean;
}

export type DirectoryState = { status: "idle" | "loading" } | { status: "ready"; data: Directory } | { status: "error"; error: string };

const isOpen = (c: CycleClass) => {
  const n = c.counts || { draft: 0, reviewed: 0, approved: 0, published: 0, not_started: 0 };
  return n.draft + n.reviewed + n.approved > 0 || (c.cycle != null && n.published < (c.students || 0));
};

export function buildDirectory(rows: CoverageRow[], cycles: CycleClass[] | null): Directory {
  const byClass = new Map((cycles ?? []).map((c) => [c.class_group_id, c]));
  const classes: DirClass[] = rows.map((r) => {
    const c = byClass.get(r.class_group_id);
    return {
      id: r.class_group_id,
      name: c?.name || M.coverage.unknownClass(r.class_group_id),
      gradeId: r.grade_id,
      gradeName: c?.grade_name ?? null,
      programId: r.program_id,
      programName: c?.program_name ?? null,
      students: c?.students ?? 0,
      openCycle: c ? isOpen(c) : false,
      template: r.template_id != null ? { id: r.template_id, name: r.template_name || "", version: r.version, via: r.binding?.scope ?? null } : null,
    };
  });
  // Classes the coverage call didn't place still count (no programme known).
  for (const c of cycles ?? []) {
    if (rows.some((r) => r.class_group_id === c.class_group_id)) continue;
    classes.push({ id: c.class_group_id, name: c.name, gradeId: null, gradeName: c.grade_name, programId: null, programName: c.program_name, students: c.students, openCycle: isOpen(c), template: null });
  }
  const group = (key: (c: DirClass) => number | null, name: (c: DirClass, id: number) => string, withProgram = false) => {
    const map = new Map<number, DirGroup>();
    for (const c of classes) {
      const id = key(c);
      if (id == null) continue;
      const g = map.get(id) ?? { id, name: name(c, id), classIds: [], ...(withProgram ? { programId: c.programId } : {}) };
      g.classIds.push(c.id);
      map.set(id, g);
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  };
  return {
    classes: classes.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })),
    programmes: group((c) => c.programId, (c, id) => c.programName || M.coverage.unknownProgramme(id)),
    grades: group((c) => c.gradeId, (c, id) => c.gradeName || M.coverage.unknownGrade(id), true),
    uncovered: classes.filter((c) => !c.template).length,
    named: cycles != null,
  };
}

// ── shared store ─────────────────────────────────────────────────────────────

let state: DirectoryState = { status: "idle" };
let inflight: Promise<void> | null = null;
let periodKey = "";
let lastPeriod: { term?: string | null; year?: string | null } = {};
const listeners = new Set<() => void>();
const set = (s: DirectoryState) => {
  state = s;
  listeners.forEach((l) => l());
};
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};
const snapshot = () => state;

/** Load (or refresh) the directory. Keeps showing the previous data while refreshing. */
export function loadDirectory(period: { term?: string | null; year?: string | null }, force = false): Promise<void> {
  lastPeriod = period;
  const key = `${period.term ?? ""}|${period.year ?? ""}`;
  if (!force && key === periodKey && (state.status === "ready" || inflight)) return inflight ?? Promise.resolve();
  periodKey = key;
  if (state.status !== "ready") set({ status: "loading" });
  const run = (async () => {
    try {
      const [coverage, cycles] = await Promise.all([
        managerApi.coverage(),
        period.term && period.year ? managerApi.cycles(period.term, period.year).catch(() => null) : Promise.resolve(null),
      ]);
      set({ status: "ready", data: buildDirectory(coverage.class_groups || [], cycles) });
    } catch (e) {
      if (state.status !== "ready") set({ status: "error", error: toStudioError(e).message });
      throw e;
    } finally {
      inflight = null;
    }
  })();
  inflight = run;
  return run;
}

/** Reload after bindings change (keeps the old data on screen until the new arrives). */
export function refreshDirectory(): Promise<void> {
  return loadDirectory(lastPeriod, true).catch(() => undefined);
}

/** The directory for the signed-in user's current term; loads on first use. */
export function useDirectory(): { state: DirectoryState; refresh: () => Promise<void>; refreshing: boolean } {
  const { user } = useAuth();
  const period = { term: (user?.currentAcademicTerm?.name as string | undefined) ?? null, year: (user?.currentAcademicYear?.name as string | undefined) ?? null };
  const current = useSyncExternalStore(subscribe, snapshot, snapshot);
  const [refreshing, setRefreshing] = useState(false);
  const { term, year } = period;
  useEffect(() => {
    void loadDirectory({ term, year }).catch(() => undefined);
  }, [term, year]);
  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadDirectory({ term, year }, true);
    } finally {
      setRefreshing(false);
    }
  }, [term, year]);
  return { state: current, refresh, refreshing };
}

/** Classes a binding reaches (before more specific bindings are taken into account). */
export function classesFor(dir: Directory, scope: BindingScope, scopeId: number | null): DirClass[] {
  if (scope === "tenant") return dir.classes;
  if (scope === "program") return dir.classes.filter((c) => c.programId === scopeId);
  if (scope === "grade") return dir.classes.filter((c) => c.gradeId === scopeId);
  return dir.classes.filter((c) => c.id === scopeId);
}

/** Display name of a binding's scope. */
export function scopeName(dir: Directory | null, scope: BindingScope, scopeId: number | null, fallback?: string | null): string {
  if (scope === "tenant") return M.bindings.school;
  if (fallback) return fallback;
  const id = scopeId ?? 0;
  if (scope === "program") return dir?.programmes.find((p) => p.id === id)?.name ?? M.coverage.unknownProgramme(id);
  if (scope === "grade") return dir?.grades.find((g) => g.id === id)?.name ?? M.coverage.unknownGrade(id);
  return dir?.classes.find((c) => c.id === id)?.name ?? M.coverage.unknownClass(id);
}
