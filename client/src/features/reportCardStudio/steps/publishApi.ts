/**
 * The Publish step's server calls that the shell's typed client does not
 * cover (or types differently from the server): the raw dry run, programme
 * coverage, and the school's programmes for the binding chips. All throw
 * StudioApiError ({ code, message, details? }).
 */
import axios from "../../../utils/axiosConfig";
import type { TemplateDefinition } from "../../../vendor/report-card-engine";
import { call } from "../api/errors";

const BASE = "/report-card-templates";

export interface DryRunRequest {
  definition?: TemplateDefinition;
  class_group_id?: number | null;
  view?: "termly" | "annual";
}

export interface CoverageRow {
  class_group_id: number | null;
  grade_id: number | null;
  program_id: number | null;
  template_id: number | null;
  template_name: string | null;
}

export interface Programme {
  id: number;
  name: string;
}

const num = (v: unknown): number | null => (v != null && Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : null);
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/** The programmes found on the MIS class groups (id + name), de-duplicated and sorted. */
export function programmesFrom(groups: unknown[]): Programme[] {
  const map = new Map<number, string>();
  for (const raw of groups) {
    if (!raw || typeof raw !== "object") continue;
    const g = raw as Record<string, unknown>;
    const grade = (g.grade && typeof g.grade === "object" ? g.grade : {}) as Record<string, unknown>;
    const prog = (g.program || g.programme || grade.program || grade.programme || {}) as Record<string, unknown>;
    const id = num(g.program_id ?? g.programme_id ?? grade.program_id ?? prog.id);
    if (id == null) continue;
    const name = text(g.program_name ?? g.programme_name ?? prog.name ?? prog.title) || map.get(id) || null;
    if (!map.has(id) || name) map.set(id, name || "");
  }
  return [...map.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => (a.name || "").localeCompare(b.name || ""));
}

export const publishApi = {
  dryRun: (templateId: number, body: DryRunRequest) => call(async () => (await axios.post<unknown>(`${BASE}/${templateId}/dry-run`, body)).data),
  coverage: () =>
    call(async () => {
      const res = await axios.get<{ class_groups?: CoverageRow[] }>(`${BASE}/coverage`);
      return res.data.class_groups ?? [];
    }),
  programmes: () =>
    call(async () => {
      const res = await axios.get<{ data?: unknown[] }>("/courses/class-groups");
      return programmesFrom(Array.isArray(res.data?.data) ? res.data.data : []);
    }),
};
