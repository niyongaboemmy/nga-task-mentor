import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "react-toastify";
import { AlertTriangle, ArrowRight, Check, CheckCircle2, Clock3, Loader2, Send } from "lucide-react";
import Modal from "../../ui/Modal";
import { useAuth } from "../../../contexts/AuthContext";
import { ReportCardWorkflowApi, type MySubmissionRow, type MySubmissions } from "../../../services/reportCardWorkflowApi";
import { popupKey, promptState, readyRows, rowKey, STATUS_TEXT, summaryLine } from "./model";

/**
 * "Your marks are complete: submit them." The step after recording marks, on
 * the teacher dashboard: a clear prompt when a subject has every mark in, a
 * dialog (opening by itself once a day) that submits the ready subjects in one
 * press, and a quiet confirmation once everything is submitted. The server
 * decides what is ready and checks it again on submit.
 */

const chip = "inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold";
const TONE: Record<MySubmissionRow["status"], string> = {
  ready: "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300",
  submitted: "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300",
  missing: "bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300",
  not_ready: "bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-200",
};
const ICON: Record<MySubmissionRow["status"], React.ReactNode> = {
  ready: <Check className="h-3.5 w-3.5" aria-hidden />,
  submitted: <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />,
  missing: <AlertTriangle className="h-3.5 w-3.5" aria-hidden />,
  not_ready: <Clock3 className="h-3.5 w-3.5" aria-hidden />,
};
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "");

const SubmitMarksPrompt: React.FC = () => {
  const { user } = useAuth();
  const [data, setData] = useState<MySubmissions | null>(null);
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const d = await ReportCardWorkflowApi.mySubmissions();
      setData(d);
      setPicked(new Set(readyRows(d).map(rowKey)));
      return d;
    } catch {
      // The dashboard works without the shortcut; the report cards page still has the step.
      setData(null);
      return null;
    }
  }, []);

  useEffect(() => {
    let alive = true;
    void load().then((d) => {
      if (!alive || !d || promptState(d) !== "ready") return;
      const key = popupKey(user?.id, d);
      try {
        if (window.localStorage.getItem(key)) return;
        window.localStorage.setItem(key, "1");
      } catch {
        /* private mode: the banner is still there */
      }
      setOpen(true);
    });
    return () => {
      alive = false;
    };
  }, [load, user?.id]);

  const state = promptState(data);
  const ready = useMemo(() => (data ? readyRows(data) : []), [data]);
  const count = ready.filter((r) => picked.has(rowKey(r))).length;

  const submit = async () => {
    if (!data || !count || busy) return;
    setBusy(true);
    try {
      const res = await ReportCardWorkflowApi.submitMyMarks({
        term: data.term,
        academic_year: data.academic_year,
        items: ready.filter((r) => picked.has(rowKey(r))).map((r) => ({ class_group_id: r.class_group_id, subject_id: r.subject_id })),
      });
      setData(res.data);
      setPicked(new Set(readyRows(res.data).map(rowKey)));
      setDone(count);
      toast.success(res.message);
    } catch (e: any) {
      const body = e?.response?.data;
      if (body?.data?.rows) {
        setData(body.data);
        setPicked(new Set(readyRows(body.data).map(rowKey)));
      }
      toast.error(body?.message ?? "The marks couldn't be submitted. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const close = () => {
    setOpen(false);
    setDone(null);
  };

  if (!data || (state === "hidden" && !open)) return null;

  return (
    <>
      {state === "ready" && (
        <section className="flex flex-wrap items-center gap-4 rounded-2xl border border-blue-200 bg-blue-50 p-4 dark:border-blue-500/30 dark:bg-blue-500/10 sm:p-5" data-testid="submit-marks-banner" aria-label="Submit your marks">
          <span className="relative grid h-12 w-12 flex-none place-items-center rounded-full bg-blue-600 text-white">
            <span className="absolute inset-0 rounded-full bg-blue-600 opacity-40 motion-safe:animate-ping" aria-hidden />
            <Send className="relative h-5 w-5" aria-hidden />
          </span>
          <div className="min-w-0 flex-1 basis-56">
            <p className="text-xs font-semibold uppercase tracking-wide text-blue-700 dark:text-blue-300">Next step · {data.term}</p>
            <p className="text-lg font-bold text-gray-900 dark:text-white">
              {`${data.totals.ready} subject${data.totals.ready === 1 ? "" : "s"} ready to submit.`}
            </p>
            <p className="text-sm text-gray-700 dark:text-gray-200">{summaryLine(data)}</p>
          </div>
          <button type="button" onClick={() => setOpen(true)} className="inline-flex min-h-[2.75rem] items-center gap-2 rounded-full bg-blue-600 px-5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 max-sm:w-full max-sm:justify-center" data-testid="submit-marks-open">
            <Send className="h-4 w-4" aria-hidden /> Submit marks
          </button>
        </section>
      )}
      {state === "done" && (
        <section className="flex flex-wrap items-center gap-3 rounded-2xl border border-gray-200 bg-white px-4 py-3 dark:border-gray-700/40 dark:bg-gray-800/40" data-testid="submit-marks-done">
          <CheckCircle2 className="h-5 w-5 flex-none text-blue-600 dark:text-blue-400" aria-hidden />
          <p className="min-w-0 flex-1 text-sm text-gray-800 dark:text-gray-100">
            <strong>Marks submitted</strong> for all {data.totals.all} subject{data.totals.all === 1 ? "" : "s"} · {data.term}
          </p>
          <button type="button" onClick={() => setOpen(true)} className="rounded-full px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-blue-300 dark:hover:bg-blue-500/10">
            View
          </button>
        </section>
      )}

      <Modal
        isOpen={open}
        onClose={close}
        size="lg"
        title={done != null ? "Marks submitted" : "Submit your marks"}
        subtitle={`${data.term} · ${data.academic_year}`}
        bodyClassName="p-0"
        footer={
          <div className="flex flex-wrap items-center justify-end gap-2 px-5 py-4">
            <button type="button" onClick={close} className="min-h-[2.5rem] rounded-full border border-gray-200 px-4 text-sm font-semibold text-gray-700 hover:bg-gray-50 dark:border-gray-700/40 dark:text-gray-200 dark:hover:bg-gray-800/50">
              {done != null || !count ? "Close" : "Not now"}
            </button>
            {done == null && ready.length > 0 && (
              <button type="button" onClick={() => void submit()} disabled={!count || busy} className="inline-flex min-h-[2.5rem] items-center gap-2 rounded-full bg-blue-600 px-5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50" data-testid="submit-marks-confirm">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Send className="h-4 w-4" aria-hidden />}
                {busy ? "Submitting…" : `Submit ${count} subject${count === 1 ? "" : "s"}`}
              </button>
            )}
          </div>
        }
      >
        <div data-testid="submit-marks-dialog">
          {done != null ? (
            <div className="px-5 py-8 text-center" role="status">
              <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-blue-600 text-white motion-safe:animate-bounce">
                <Check className="h-7 w-7" aria-hidden />
              </span>
              <p className="mt-4 text-lg font-bold text-gray-900 dark:text-white">
                {done} subject{done === 1 ? "" : "s"} submitted
              </p>
              <p className="mx-auto mt-1 max-w-sm text-sm text-gray-600 dark:text-gray-300">The class teacher and reviewers can now go on with the report cards. A reviewer can reopen a subject if a mark needs a change.</p>
            </div>
          ) : (
            <p className="px-5 pt-4 text-sm text-gray-600 dark:text-gray-300">
              {ready.length ? "Submitting tells the reviewers these marks are final for the report cards." : "Nothing to submit right now."}
            </p>
          )}
          <ul className="mt-3 divide-y divide-gray-100 border-t border-gray-100 dark:divide-gray-700/30 dark:border-gray-700/30">
            {data.rows.map((r) => {
              const key = rowKey(r);
              const pickable = r.status === "ready" && done == null;
              // Marks still missing are only mentioned: the subject can be submitted anyway.
              const gap = r.status !== "submitted" && r.status !== "not_ready" && r.missing > 0;
              return (
                <li key={key} className="flex items-center gap-3 px-5 py-3">
                  {pickable ? (
                    <input
                      type="checkbox"
                      checked={picked.has(key)}
                      onChange={() =>
                        setPicked((s) => {
                          const n = new Set(s);
                          if (n.has(key)) n.delete(key);
                          else n.add(key);
                          return n;
                        })
                      }
                      aria-label={`Submit ${r.subject_name}, ${r.class_name}`}
                      className="h-5 w-5 flex-none rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                    />
                  ) : (
                    <span className="h-5 w-5 flex-none" aria-hidden />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-gray-900 dark:text-white">{r.subject_name}</p>
                    <p className="truncate text-xs text-gray-600 dark:text-gray-300">
                      {[r.subject_code, r.class_name, `${r.students} student${r.students === 1 ? "" : "s"}`].filter(Boolean).join(" · ")}
                    </p>
                    {r.returned_reason && r.status !== "submitted" ? <p className="mt-0.5 text-xs text-orange-700 dark:text-orange-300">Returned: {r.returned_reason}</p> : null}
                    {r.note ? <p className="mt-0.5 text-xs text-gray-600 dark:text-gray-300">{r.note}</p> : null}
                  </div>
                  <span className={`${chip} ${gap ? TONE.missing : TONE[r.status]}`} data-testid={gap ? `marks-missing-${rowKey(r)}` : undefined}>
                    {gap ? ICON.missing : ICON[r.status]}
                    {gap ? `${r.missing} missing` : r.status === "submitted" && r.submitted_at ? `Submitted ${day(r.submitted_at)}` : STATUS_TEXT[r.status]}
                  </span>
                  {gap ? (
                    <Link to={r.url} onClick={close} className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-500/10">
                      Fix <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                    </Link>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      </Modal>
    </>
  );
};

export default SubmitMarksPrompt;
