import axios from "../utils/axiosConfig";

/**
 * Empty assessments clean-up (server: routes/marksCleanup.ts, rules in
 * services/emptyAssessments.ts). Super admins only.
 */

export type CleanupKind = "assignment" | "quiz" | "manual";

export interface EmptyAssessment {
  kind: CleanupKind;
  id: number;
  title: string;
  subject_id: number;
  subject_name: string;
  subject_code: string | null;
  class_groups: string[];
  teachers: string[];
  created_by: string | null;
  created_at: string | null;
  at: string | null;
  closed: boolean;
  category: string | null;
  expected: number | null;
  submissions: number;
  locked: boolean;
  /** draft / removed: not published, yet still on the report card (older servers omit it). */
  state?: "live" | "draft" | "removed";
  url: string;
}

export interface RemovedAssessment {
  kind: CleanupKind;
  id: number;
  title: string;
  subject_id: number;
  subject_name: string;
  removed_by_name: string | null;
  removed_at: string;
}

export interface CleanupList {
  term: string | null;
  academic_year: string | null;
  items: EmptyAssessment[];
  removed: RemovedAssessment[];
  totals: { empty: number; marks_expected: number; subjects: number; locked: number; with_submissions: number };
}

export interface CleanupOutcome {
  done: Array<{ kind: CleanupKind; id: number; title: string }>;
  refused: Array<{ kind: CleanupKind; id: number; title: string | null; reason: string }>;
}

export type CleanupPick = { kind: CleanupKind; id: number };

export const MarksCleanupApi = {
  async list(): Promise<CleanupList> {
    return (await axios.get("/marks-cleanup")).data.data;
  },
  async remove(items: CleanupPick[]): Promise<CleanupOutcome> {
    return (await axios.post("/marks-cleanup/remove", { items })).data.data;
  },
  async restore(items: CleanupPick[]): Promise<CleanupOutcome> {
    return (await axios.post("/marks-cleanup/restore", { items })).data.data;
  },
};
