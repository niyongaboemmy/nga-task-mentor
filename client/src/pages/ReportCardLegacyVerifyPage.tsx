import { useCallback, useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import axios, { isAxiosError } from "axios";
import { AlertTriangle, CheckCircle2, Clock3, XCircle } from "lucide-react";
import { API_BASE_URL } from "../utils/axiosConfig";
import { Skeleton } from "../components/ui/Skeleton";

/**
 * Public page the QR code on a Normal / TVET report card opens on screen
 * (/verify/report-card/<uuid>?v=<version>&tid=<school>). No sign-in. It reads
 * GET /api/public/verify/report-card/:uuid and says one of: valid, a preview
 * that is not approved yet, a withdrawn version, or not found.
 */
interface Answer {
  verified: boolean;
  provisional?: boolean;
  superseded?: boolean;
  message?: string;
  data?: { student_name?: string; class_name?: string; term?: string; academic_year?: string; version?: number; current_version?: number | null; issued_by?: string; approved_at?: string | null; grade?: string | null };
}
type Phase = "loading" | "valid" | "preview" | "withdrawn" | "notfound" | "error";

const publicApi = axios.create({ baseURL: API_BASE_URL, timeout: 15000 });

const LOOK: Record<Exclude<Phase, "loading">, { icon: typeof CheckCircle2; tone: string; label: string; text: string }> = {
  valid: { icon: CheckCircle2, tone: "border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-blue-200", label: "Valid", text: "This report card was approved by the school." },
  preview: { icon: Clock3, tone: "border-orange-200 bg-orange-50 text-orange-800 dark:border-orange-900/60 dark:bg-orange-950/30 dark:text-orange-200", label: "Preview: not approved yet", text: "The school is still preparing this report card. It is not an official document until it is approved." },
  withdrawn: { icon: AlertTriangle, tone: "border-orange-200 bg-orange-50 text-orange-800 dark:border-orange-900/60 dark:bg-orange-950/30 dark:text-orange-200", label: "Withdrawn version", text: "This version of the report card was withdrawn and is no longer valid." },
  notfound: { icon: XCircle, tone: "border-red-200 bg-red-50 text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200", label: "Not found", text: "No report card has this code." },
  error: { icon: XCircle, tone: "border-gray-200 text-gray-800 dark:border-panel-line dark:text-gray-200", label: "Couldn't check", text: "We could not check the report card right now." },
};

export default function ReportCardLegacyVerifyPage() {
  const { uuid = "" } = useParams();
  const [params] = useSearchParams();
  const [state, setState] = useState<{ phase: Phase; answer?: Answer }>({ phase: "loading" });

  const load = useCallback(() => {
    setState({ phase: "loading" });
    publicApi
      .get<Answer>(`/public/verify/report-card/${encodeURIComponent(uuid)}`, { params: { v: params.get("v") ?? undefined, tid: params.get("tid") ?? undefined } })
      .then((r) => setState({ phase: r.data.verified ? "valid" : r.data.provisional ? "preview" : r.data.superseded ? "withdrawn" : "notfound", answer: r.data }))
      .catch((e: unknown) => setState({ phase: isAxiosError(e) && e.response?.status === 404 ? "notfound" : "error" }));
  }, [uuid, params]);

  useEffect(() => {
    document.title = "Report card check · Amashuri";
    load();
  }, [load]);

  const d = state.answer?.data;
  const look = state.phase === "loading" ? null : LOOK[state.phase];
  const rows: Array<[string, string | null | undefined]> = [
    ["School", d?.issued_by],
    ["Learner", d?.student_name],
    ["Class", d?.class_name],
    ["Term", [d?.term, d?.academic_year].filter(Boolean).join(" · ")],
    ["Version", d?.version != null ? String(d.version) : null],
    ["Approved", d?.approved_at ? new Date(d.approved_at).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : null],
  ];

  return (
    <main className="flex min-h-screen items-start justify-center bg-gray-100 px-4 py-10 dark:bg-black sm:items-center">
      <div className="w-full max-w-md rounded-3xl border border-gray-200 bg-white p-6 dark:border-panel-line dark:bg-panel-dark" data-testid="legacy-verify">
        <p className="text-xs font-semibold uppercase tracking-wide text-primary">Amashuri</p>
        <h1 className="mt-1 text-xl font-semibold text-text-primary-light dark:text-text-primary-dark">Report card check</h1>
        <div className="mt-5 min-h-[160px]" aria-busy={state.phase === "loading"} aria-live="polite">
          {!look ? (
            <div role="status" aria-label="Checking the report card…" className="space-y-3">
              <Skeleton className="h-16 w-full rounded-2xl" />
              <Skeleton className="h-5 w-full rounded-full" />
              <Skeleton className="h-5 w-full rounded-full" />
            </div>
          ) : (
            <>
              <div className={`flex items-start gap-3 rounded-2xl border p-4 ${look.tone}`} role={state.phase === "valid" ? "status" : "alert"}>
                <look.icon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-semibold">{look.label}</p>
                  <p className="mt-0.5 text-sm">{look.text}</p>
                </div>
              </div>
              <dl className="mt-5 grid grid-cols-[auto,1fr] gap-x-4 gap-y-2 text-sm">
                {rows
                  .filter(([, v]) => v)
                  .map(([k, v]) => (
                    <div key={k} className="contents">
                      <dt className="text-gray-500 dark:text-gray-400">{k}</dt>
                      <dd className="font-medium text-text-primary-light dark:text-text-primary-dark">{v}</dd>
                    </div>
                  ))}
              </dl>
              {state.phase === "error" && (
                <button type="button" onClick={load} className="mt-4 inline-flex items-center rounded-full bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2">
                  Try again
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </main>
  );
}
