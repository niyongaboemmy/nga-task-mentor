/**
 * Data-entry endpoints (plan 11.4). Every call throws StudioApiError
 * ({ code, message, status, details }).
 */
import axios from "../../../utils/axiosConfig";
import type { ReportCardDocument } from "../../../services/reportCardApi";
import { call } from "../../reportCardStudio/api/errors";
import type {
  AiDraftResult,
  CellChange,
  CommentTone,
  CompletenessResult,
  ImportResult,
  OverrideResult,
  PatchResult,
  RequirementsMatrix,
  StudioFlags,
} from "./types";

const ifMatch = (etag: string | null | undefined) => (etag ? { headers: { "If-Match": `"${etag}"` } } : {});

/** Filename from Content-Disposition, if the server sent one. */
function filenameOf(header: unknown, fallback: string): string {
  const m = typeof header === "string" ? /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(header) : null;
  return m ? decodeURIComponent(m[1]) : fallback;
}

export const dataEntryApi = {
  flags: () => call(async () => (await axios.get<StudioFlags>("/report-card-templates/flags")).data),

  requirements: (cycleId: number, classGroupId?: number | null) =>
    call(
      async () =>
        (await axios.get<RequirementsMatrix>(`/report-cycles/${cycleId}/requirements`, { params: classGroupId ? { class_group_id: classGroupId } : {} })).data,
    ),

  /** The learner's real card (document + Studio payload) for "Fill in on the card". */
  cardDocument: (cycleId: number, reportCardId: number) =>
    call(async () => (await axios.get<{ document: ReportCardDocument }>(`/report-cycles/${cycleId}/cards/${reportCardId}/document`)).data.document),

  completeness: (cycleId: number) => call(async () => (await axios.get<CompletenessResult>(`/report-cycles/${cycleId}/completeness`)).data),

  patchInputs: (reportCardId: number, changes: CellChange[], etag: string | null) =>
    call(async () => (await axios.patch<PatchResult>(`/report-cards/${reportCardId}/inputs`, { changes, etag: etag ?? undefined }, ifMatch(etag))).data),

  aiDraft: (reportCardId: number, targets: Array<{ key: string; subject_id?: number | null }>, tone?: CommentTone) =>
    call(async () => (await axios.post<AiDraftResult>(`/report-cards/${reportCardId}/inputs/ai-draft`, { targets, tone })).data),

  waive: (reportCardId: number, body: { requirement_key: string; subject_id?: number | null; reason: string }) =>
    call(async () => (await axios.post<OverrideResult>(`/report-cards/${reportCardId}/overrides`, body)).data),

  unwaive: (reportCardId: number, overrideId: number) =>
    call(async () => (await axios.delete<{ id: number; removed: boolean }>(`/report-cards/${reportCardId}/overrides/${overrideId}`)).data),

  exportInputs: (cycleId: number, fallbackName: string) =>
    call(async () => {
      const res = await axios.get<Blob>(`/report-cycles/${cycleId}/inputs/export`, { responseType: "blob" });
      return { blob: res.data, filename: filenameOf(res.headers?.["content-disposition"], fallbackName) };
    }),

  importInputs: (cycleId: number, file: File, dryRun: boolean) =>
    call(async () => {
      const form = new FormData();
      form.append("file", file);
      return (await axios.post<ImportResult>(`/report-cycles/${cycleId}/inputs/import`, form, { params: dryRun ? { dry_run: 1 } : {} })).data;
    }),
};

export type DataEntryApi = typeof dataEntryApi;
