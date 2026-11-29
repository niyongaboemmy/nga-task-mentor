/**
 * Public page behind the QR code printed on Report Card Studio cards:
 * /verify/:code?v=<version>&tid=<school>. No sign-in. Shows only what the
 * server answers (school, learner initials, class, term, status, issue date).
 * A plain axios instance is used on purpose: no session header is sent and a
 * 401 never bounces a visitor to the sign-in page.
 */
import { useCallback, useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import axios, { isAxiosError } from "axios";
import { motion, useReducedMotion } from "framer-motion";
import { CheckCircle2, AlertTriangle, XCircle, RotateCcw } from "lucide-react";
import { API_BASE_URL } from "../utils/axiosConfig";
import { Skeleton } from "../components/ui/Skeleton";

/** Every user-facing string of this page (translation later). */
const S = {
  title: "Report card check",
  product: "Amashuri",
  loading: "Checking the report card…",
  status: {
    valid: { label: "Valid", text: "This report card was issued by the school and has not been changed since." },
    replaced: { label: "Replaced", text: "The school issued a newer version of this report card. Ask the family for the latest copy." },
    withdrawn: { label: "Withdrawn", text: "The school withdrew this report card. It is no longer valid." },
  },
  olderVersion: (shown: number, current: number) => `This copy is version ${shown}; the valid version is ${current}.`,
  fields: { school: "School", learner: "Learner", className: "Class", term: "Term", issued: "Issued", code: "Code" },
  notFound: "No report card has this code. Check the code printed under the QR code and try again.",
  error: "We could not check the report card right now.",
  retry: "Try again",
  limited: "Too many checks from this connection. Wait a minute and try again.",
  privacy: "Only the learner's initials are shown, to protect their privacy.",
};

type Status = keyof typeof S.status;
interface Result {
  status: Status;
  code: string;
  school: string;
  learner_initials: string | null;
  class_name: string | null;
  term: string | null;
  academic_year: string | null;
  version: number;
  issued_at: string | null;
  current_version: number | null;
  version_matches: boolean;
}

const publicApi = axios.create({ baseURL: API_BASE_URL, timeout: 15000 });

const TONE: Record<Status, string> = {
  valid: "border-blue-200 bg-primary-soft text-blue-800 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-200",
  replaced: "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200",
  withdrawn: "border-red-200 bg-red-50 text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200",
};
const ICON = { valid: CheckCircle2, replaced: AlertTriangle, withdrawn: XCircle };

function useDelayed(on: boolean, delay = 150, keep = 300) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    if (on) t = setTimeout(() => setShown(true), delay);
    else if (shown) t = setTimeout(() => setShown(false), keep);
    return () => clearTimeout(t);
  }, [on, delay, keep, shown]);
  return shown;
}

export default function ReportCardVerifyPage() {
  const { code = "" } = useParams();
  const [params] = useSearchParams();
  const reduce = useReducedMotion();
  const [state, setState] = useState<{ phase: "loading" | "ok" | "notfound" | "error"; data?: Result; message?: string }>({ phase: "loading" });
  const showSkeleton = useDelayed(state.phase === "loading");

  const load = useCallback(() => {
    setState({ phase: "loading" });
    publicApi
      .get<Result>(`/report-card-verify/${encodeURIComponent(code)}`, { params: { v: params.get("v") ?? undefined, tid: params.get("tid") ?? undefined } })
      .then((r) => setState({ phase: "ok", data: r.data }))
      .catch((e: unknown) => {
        const status = isAxiosError(e) ? e.response?.status : undefined;
        if (status === 404) setState({ phase: "notfound" });
        else setState({ phase: "error", message: status === 429 ? S.limited : S.error });
      });
  }, [code, params]);

  useEffect(() => {
    document.title = `${S.title} · ${S.product}`;
    load();
  }, [load]);

  const d = state.data;
  const Icon = d ? ICON[d.status] : CheckCircle2;
  const issued = d?.issued_at ? new Date(d.issued_at).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : null;

  return (
    <main className="flex min-h-screen items-start justify-center bg-gray-100 px-4 py-10 dark:bg-black sm:items-center">
      <div className="w-full max-w-md rounded-3xl border border-gray-200 bg-white p-6 dark:border-panel-line dark:bg-panel-dark">
        <p className="text-xs font-semibold uppercase tracking-wide text-primary">{S.product}</p>
        <h1 className="mt-1 text-xl font-semibold text-text-primary-light dark:text-text-primary-dark">{S.title}</h1>

        <div className="mt-5 min-h-[220px]" aria-busy={state.phase === "loading"} aria-live="polite">
          {state.phase === "loading" ? (
            showSkeleton ? (
              <div role="status" aria-label={S.loading} className="space-y-3">
                <Skeleton className="h-16 w-full rounded-2xl" />
                {[0, 1, 2, 3].map((i) => (
                  <Skeleton key={i} className="h-5 w-full rounded-full" />
                ))}
              </div>
            ) : null
          ) : state.phase === "ok" && d ? (
            <motion.div initial={reduce ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }}>
              <div className={`flex items-start gap-3 rounded-2xl border p-4 ${TONE[d.status]}`}>
                <Icon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-semibold">{S.status[d.status].label}</p>
                  <p className="mt-0.5 text-sm">{S.status[d.status].text}</p>
                  {d.status === "valid" && !d.version_matches && d.current_version != null ? <p className="mt-1 text-sm">{S.olderVersion(Number(params.get("v")), d.current_version)}</p> : null}
                </div>
              </div>
              <dl className="mt-5 grid grid-cols-[auto,1fr] gap-x-4 gap-y-2 text-sm">
                {(
                  [
                    [S.fields.school, d.school],
                    [S.fields.learner, d.learner_initials],
                    [S.fields.className, d.class_name],
                    [S.fields.term, [d.term, d.academic_year].filter(Boolean).join(" · ") || null],
                    [S.fields.issued, issued],
                    [S.fields.code, d.code],
                  ] as Array<[string, string | null]>
                ).map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="text-gray-500 dark:text-gray-400">{k}</dt>
                    <dd className="font-medium text-text-primary-light dark:text-text-primary-dark">{v || "—"}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-5 text-xs text-gray-500 dark:text-gray-400">{S.privacy}</p>
            </motion.div>
          ) : (
            <div role="alert" className="rounded-2xl border border-gray-200 p-4 text-sm dark:border-panel-line">
              <p className="text-text-primary-light dark:text-text-primary-dark">{state.phase === "notfound" ? S.notFound : state.message}</p>
              {state.phase === "error" ? (
                <button
                  type="button"
                  onClick={load}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-black"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" /> {S.retry}
                </button>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
