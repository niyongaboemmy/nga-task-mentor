import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, Download, Keyboard, LayoutGrid, MessageSquareText, RefreshCw, ScrollText, Search, Sparkles, Upload, X } from "lucide-react";
import { useAiAuthoring } from "../../../hooks/useAiAccess";
import { useDelayedFlag } from "../../reportCardStudio/hooks/useDelayedFlag";
import { useMediaQuery } from "../../reportCardStudio/hooks/useMediaQuery";
import { toStudioError } from "../../reportCardStudio/api/errors";
import { dataEntryApi } from "../api/dataEntryApi";
import type { CommentTone, GateFailure, ImportResult, LearnerRow, Totals } from "../api/types";
import { myColumns, schoolRequirements, type GridColumn } from "../model/columns";
import { duplicateCommentKeys, isEmpty, MISSING_STATES } from "../model/values";
import { DataEntryContext } from "../state/context";
import { useDataEntry } from "../state/useDataEntry";
import { DE_STRINGS as T } from "../strings";
import { DataEntryToaster, feedback } from "../ui/feedback";
import { Pill } from "../ui/Overlay";
import AiDraftDialog from "./AiDraftDialog";
import ApplyAllDialog from "./ApplyAllDialog";
import BlockingBanner from "./BlockingBanner";
import CardFillIn from "./CardFillIn";
import CommentDrawer, { type CellTarget } from "./CommentDrawer";
import { CompletenessBar, DeadlineText } from "./Completeness";
import DataGrid, { type PastePlan } from "./DataGrid";
import EmptyNote from "./EmptyNote";
import GridSkeleton from "./GridSkeleton";
import ImportDialog from "./ImportDialog";
import MyCommentsView from "./MyCommentsView";
import PastePreviewDialog from "./PastePreviewDialog";
import PhoneEntry from "./PhoneEntry";
import WaiverDialog from "./WaiverDialog";

export type EntryView = "grid" | "comments" | "card";

export interface FilterRequest {
  /** Requirement key to show (from a banner link), or null to clear. */
  requirement: string | null;
  missingOnly?: boolean;
  /** Changes on every request so the same filter can be asked twice. */
  nonce: number;
}

export interface DataEntryTabProps {
  cycleId: number;
  classGroupId?: number | null;
  /** Shown in the banner when the cycle has no name yet. */
  className?: string;
  view?: EntryView;
  onViewChange?: (v: EntryView) => void;
  /** Open the card fill-in on this learner. */
  focusCardId?: number | null;
  filterRequest?: FilterRequest | null;
  /** Cards the workflow refused (422 MISSING_REQUIRED_DATA). */
  serverFailures?: GateFailure[] | null;
  onDismissServerFailures?: () => void;
  /** Live totals for the workbench tab label and rings. */
  onTotalsChange?: (totals: Totals, rows: LearnerRow[]) => void;
  /** Which workflow step the banner checks against. */
  gateAction?: "review" | "approve";
}

/**
 * The workbench "Data to complete" tab (plan 11.2-11.5): toolbar with
 * completeness and deadline, the blocking banner, filters, then the grid,
 * "My comments" or the card fill-in; one learner at a time under 860 px.
 */
/** The tab with its own toast container (data-entry toasts never use the app's top-right one). */
export default function DataEntryTab(props: DataEntryTabProps) {
  return (
    <>
      <DataEntryToaster />
      <DataEntryTabBody {...props} />
    </>
  );
}

function DataEntryTabBody(props: DataEntryTabProps) {
  const entry = useDataEntry(props.cycleId, props.classGroupId);
  const narrow = useMediaQuery("(max-width: 860px)");
  const ai = useAiAuthoring();
  const [viewState, setViewState] = useState<EntryView>(props.view ?? "grid");
  const view = props.view ?? viewState;
  const setView = (v: EntryView) => {
    setViewState(v);
    props.onViewChange?.(v);
  };
  const [missingOnly, setMissingOnly] = useState(false);
  const [mine, setMine] = useState(false);
  const [query, setQuery] = useState("");
  const [focusReq, setFocusReq] = useState<string | null>(null);
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [drawer, setDrawer] = useState<CellTarget | null>(null);
  const [waiveTarget, setWaiveTarget] = useState<CellTarget | null>(null);
  const [paste, setPaste] = useState<PastePlan | null>(null);
  const [applyCol, setApplyCol] = useState<GridColumn | null>(null);
  const [aiTargets, setAiTargets] = useState<CellTarget[] | null>(null);
  const [aiProgress, setAiProgress] = useState<{ done: number; total: number } | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [cardId, setCardId] = useState<number | null>(props.focusCardId ?? null);
  const showSkeleton = useDelayedFlag(entry.status === "loading");

  const { onTotalsChange } = props;
  useEffect(() => {
    if (entry.status === "ready") onTotalsChange?.(entry.totals, entry.rows);
  }, [entry.totals, entry.rows, entry.status, onTotalsChange]);

  useEffect(() => {
    if (props.focusCardId) setCardId(props.focusCardId);
  }, [props.focusCardId]);

  useEffect(() => {
    const f = props.filterRequest;
    if (!f) return;
    setFocusReq(f.requirement);
    setMissingOnly(f.missingOnly ?? !!f.requirement);
    setErrorsOnly(false);
    setQuery("");
  }, [props.filterRequest]);

  // ─── what is shown ────────────────────────────────────────────────────────
  const errorKeys = useMemo(() => new Set(Object.entries(entry.cellUi).filter(([, u]) => u.status === "error").map(([k]) => k)), [entry.cellUi]);
  const shownCols = useMemo(() => {
    let cols = mine ? myColumns(entry.columns, entry.rows) : entry.columns;
    if (focusReq) cols = cols.filter((c) => c.requirement.key === focusReq || c.id === focusReq);
    return cols;
  }, [entry.columns, entry.rows, mine, focusReq]);
  const shownRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entry.rows.filter((r) => {
      if (q && !`${r.name ?? ""} ${r.registration_number ?? ""}`.toLowerCase().includes(q)) return false;
      if (missingOnly && !shownCols.some((c) => r.cells[c.id]?.required && MISSING_STATES.has(r.cells[c.id]!.state))) return false;
      if (errorsOnly && !shownCols.some((c) => errorKeys.has(`${r.report_card_id}|${c.id}`) || r.cells[c.id]?.state === "invalid")) return false;
      return true;
    });
  }, [entry.rows, query, missingOnly, errorsOnly, shownCols, errorKeys]);
  const missingByCol = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of entry.columns) m.set(c.id, entry.rows.filter((r) => r.cells[c.id]?.required && MISSING_STATES.has(r.cells[c.id]!.state)).length);
    return m;
  }, [entry.columns, entry.rows]);
  const duplicates = useMemo(() => duplicateCommentKeys(entry.rows, entry.columns), [entry.rows, entry.columns]);
  const commentCols = entry.columns.filter((c) => c.editor === "longtext");
  const emptyComments = (cols: GridColumn[]) =>
    shownRows.flatMap((r) => cols.filter((c) => r.cells[c.id]?.editable && isEmpty(r.cells[c.id]?.value)).map((c) => ({ cardId: r.report_card_id, colId: c.id })));
  const toolbarAiTargets = emptyComments(shownCols.filter((c) => c.editor === "longtext"));
  const attendanceMissing = entry.rows.filter((r) => Object.values(r.cells).some((c) => c.requirement === "attendance" && (c.warnings?.length || c.state === "missing"))).length;
  const schoolItems = entry.matrix ? schoolRequirements(entry.matrix).filter((r) => r.required && r.entered_by === "admin").map((r) => r.label) : [];
  const className = entry.matrix?.cycle.class_name ?? props.className ?? "";
  const filtered = missingOnly || mine || !!query || !!focusReq || errorsOnly;

  const filterTo = useCallback((requirement: string) => {
    setFocusReq(requirement);
    setMissingOnly(true);
    setErrorsOnly(false);
    setView("grid");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ─── actions ──────────────────────────────────────────────────────────────
  const runBulk = async (edits: Array<{ cardId: number; colId: string; value: unknown; approve?: boolean }>, doneText: (n: number) => string) => {
    if (!edits.length) return;
    setBulkBusy(true);
    const id = feedback.loading(T.grid.progress(0, edits.length));
    try {
      const out = await entry.setMany(edits);
      if (out.errors.length)
        feedback.fail(id, T.bulk.errors(out.errors.length), {
          detail: out.saved ? T.bulk.saved(out.saved) : out.errors[0]?.message,
          actionLabel: T.bulk.showErrors(out.errors.length),
          onAction: () => {
            setErrorsOnly(true);
            setView("grid");
          },
        });
      else feedback.done(id, doneText(out.saved), { undo: () => void out.undo().then(() => feedback.info(T.bulk.undone)) });
    } finally {
      setBulkBusy(false);
    }
  };

  const download = async () => {
    setExporting(true);
    try {
      const { blob, filename } = await dataEntryApi.exportInputs(props.cycleId, `report-card-data-${(className || "class").replace(/\s+/g, "-")}.xlsx`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      feedback.success(T.excel.downloaded);
    } catch (e) {
      feedback.error(toStudioError(e).message || T.excel.downloadFailed, { actionLabel: T.errors.retry, onAction: () => void download() });
    } finally {
      setExporting(false);
    }
  };

  const undoImport = async (rows: ImportResult["rows"]) => {
    await entry.reload();
    const edits = rows.flatMap((r) =>
      r.report_card_id
        ? r.changes.map((c) => ({ cardId: r.report_card_id!, colId: c.subject_id && !c.key.includes(":") ? `${c.key}:${c.subject_id}` : c.key, value: c.from ?? null }))
        : [],
    );
    await runBulk(edits, () => T.bulk.undone);
  };

  const labelOf = (key: string, subjectId: number | null) => {
    const col = entry.columns.find((c) => c.id === (subjectId && !key.includes(":") ? `${key}:${subjectId}` : key)) ?? entry.columns.find((c) => c.requirement.key === key);
    return col?.label ?? entry.matrix?.requirements.find((r) => r.key === key)?.label ?? key;
  };

  const startAi = async (tone: CommentTone) => {
    const targets = aiTargets ?? [];
    setAiProgress({ done: 0, total: new Set(targets.map((t) => t.cardId)).size });
    const res = await entry.aiDraft(targets, tone, (done, total) => setAiProgress({ done, total }));
    setAiProgress(null);
    setAiTargets(null);
    if (res.stopped) {
      feedback.error(res.stopped.message || T.ai.off, { id: "de-ai" });
      return;
    }
    if (res.drafted) feedback.success(T.ai.drafted(res.drafted), { detail: res.failed.length ? T.ai.failed(res.failed.length) : undefined });
    else feedback.error(res.failed[0] ?? res.skipped[0] ?? T.ai.nothing, { id: "de-ai" });
  };

  const approveAllDrafts = () => {
    const edits = shownRows.flatMap((r) =>
      shownCols.filter((c) => r.cells[c.id]?.state === "draft" && r.cells[c.id]?.editable).map((c) => ({ cardId: r.report_card_id, colId: c.id, value: r.cells[c.id]!.value, approve: true })),
    );
    void runBulk(edits, T.ai.approved);
  };
  const draftCount = shownRows.reduce((n, r) => n + shownCols.filter((c) => r.cells[c.id]?.state === "draft" && r.cells[c.id]?.editable).length, 0);

  const confirmWaiver = async (reason: string) => {
    const t = waiveTarget;
    if (!t) return false;
    const label = entry.columns.find((c) => c.id === t.colId)?.label ?? "";
    try {
      await entry.waive(t.cardId, t.colId, reason);
      feedback.success(T.waiver.done(label), {
        undo: () =>
          void entry
            .unwaive(t.cardId, t.colId)
            .then(() => feedback.info(T.waiver.removed))
            .catch((e) => feedback.error(toStudioError(e).message)),
      });
      return true;
    } catch (e) {
      feedback.error(toStudioError(e).message || T.waiver.failed);
      return false;
    }
  };

  // ─── render ───────────────────────────────────────────────────────────────
  if (entry.status === "disabled") return <EmptyNote title={T.errors.disabled} />;
  if (entry.status === "error")
    return (
      <EmptyNote
        title={T.errors.load}
        hint={entry.error?.message ?? T.errors.loadHint}
        action={
          <Pill variant="primary" onClick={() => void entry.reload()}>
            {T.errors.retry}
          </Pill>
        }
      />
    );

  const loading = entry.status === "loading";
  const waiveCol = waiveTarget ? entry.columns.find((c) => c.id === waiveTarget.colId) : null;
  const waiveRow = waiveTarget ? entry.rows.find((r) => r.report_card_id === waiveTarget.cardId) : null;
  const views: Array<[EntryView, string, typeof LayoutGrid]> = [
    ["grid", T.views.grid, LayoutGrid],
    ["comments", T.views.comments, MessageSquareText],
    ["card", T.views.card, ScrollText],
  ];

  return (
    <DataEntryContext.Provider value={entry}>
      <div className="flex flex-col gap-3" aria-busy={loading || entry.refreshing || bulkBusy}>
        {/* Toolbar: completeness, deadline, views, Excel, AI */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-3xl border border-gray-200 bg-white px-4 py-3 dark:border-panel-line dark:bg-panel-dark">
          <div className="flex min-w-[220px] flex-1 flex-col gap-1">
            {loading ? (
              <span className="block h-[34px]" />
            ) : (
              <>
                <span className="text-sm font-semibold text-text-primary-light dark:text-text-primary-dark">
                  {T.completeness.learnersReady(entry.totals.ready, entry.totals.learners)} · {entry.totals.pct}%
                </span>
                <span className="flex items-center gap-3">
                  <CompletenessBar pct={entry.totals.pct} missing={entry.totals.missing} severity={entry.matrix?.cycle.severity} className="max-w-[320px] flex-1" />
                  {entry.matrix ? <DeadlineText deadline={entry.matrix.cycle.deadline} hoursLeft={entry.matrix.cycle.hours_left} severity={entry.matrix.cycle.severity} /> : null}
                </span>
              </>
            )}
          </div>
          <div className="flex rounded-full border border-gray-200 p-0.5 dark:border-panel-line" role="tablist" aria-label={T.views.label}>
            {views.map(([v, label, Icon]) => (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={view === v}
                onClick={() => setView(v)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                  view === v ? "bg-blue-600 text-white" : "text-text-secondary-light hover:bg-gray-100 dark:text-text-secondary-dark dark:hover:bg-white/5"
                }`}
              >
                <Icon className="h-3.5 w-3.5" /> <span className="hidden sm:inline">{label}</span>
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Pill onClick={() => void download()} busy={exporting} disabled={loading} title={T.toolbar.download}>
              <Download className="h-4 w-4" /> <span className="hidden lg:inline">{T.toolbar.download}</span>
            </Pill>
            <Pill onClick={() => setImportOpen(true)} disabled={loading} title={T.toolbar.upload}>
              <Upload className="h-4 w-4" /> <span className="hidden lg:inline">{T.toolbar.upload}</span>
            </Pill>
            {commentCols.length ? (
              ai.allowed ? (
                <Pill onClick={() => setAiTargets(toolbarAiTargets)} disabled={loading || !toolbarAiTargets.length} title={T.toolbar.aiDraftEmpty(toolbarAiTargets.length)}>
                  <Sparkles className="h-4 w-4" /> <span className="hidden lg:inline">{T.toolbar.aiDraft}</span>
                </Pill>
              ) : (
                <span className="text-[11px] text-text-secondary-light dark:text-text-secondary-dark" title={ai.reason ?? undefined}>
                  {T.ai.off}
                </span>
              )
            ) : null}
            {draftCount ? (
              <Pill onClick={approveAllDrafts} busy={bulkBusy}>
                {T.toolbar.aiApproveAll(draftCount)}
              </Pill>
            ) : null}
            <Pill variant="ghost" onClick={() => void entry.reload()} busy={entry.refreshing} aria-label={T.toolbar.refresh} title={T.toolbar.refresh}>
              <RefreshCw className="h-4 w-4" />
            </Pill>
          </div>
          <div className="relative h-0.5 w-full overflow-hidden rounded-full" aria-hidden={!(entry.refreshing || bulkBusy)}>
            {entry.refreshing || bulkBusy ? <div className="absolute inset-y-0 left-0 w-2/5 animate-indeterminate rounded-full bg-blue-500 motion-reduce:w-full motion-reduce:animate-pulse" /> : null}
          </div>
        </div>

        {!loading && entry.matrix ? (
          <BlockingBanner
            className={className}
            rows={entry.rows}
            requirements={entry.matrix.requirements}
            action={props.gateAction}
            serverFailures={props.serverFailures}
            attendanceMissing={attendanceMissing}
            duplicates={duplicates.size}
            schoolItems={schoolItems}
            onFilter={filterTo}
            onDismissServer={props.onDismissServerFailures}
          />
        ) : null}

        {/* Filters */}
        {view === "grid" && !narrow ? (
          <div className="flex flex-wrap items-center gap-2">
            <FilterToggle on={missingOnly} onChange={setMissingOnly} label={T.filters.missingOnly} />
            <FilterToggle on={mine} onChange={setMine} label={T.filters.mine} />
            {focusReq ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 py-0.5 pl-3 pr-1 text-xs font-medium text-blue-800 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-200">
                {T.filters.showing(entry.matrix?.requirements.find((r) => r.key === focusReq)?.label ?? focusReq)}
                <button type="button" onClick={() => setFocusReq(null)} aria-label={T.filters.clear} className="grid h-5 w-5 place-items-center rounded-full hover:bg-blue-100 dark:hover:bg-blue-500/20">
                  <X className="h-3 w-3" />
                </button>
              </span>
            ) : null}
            {errorsOnly ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 py-0.5 pl-3 pr-1 text-xs font-medium text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
                <AlertCircle className="h-3 w-3" /> {T.filters.errorsOnly}
                <button type="button" onClick={() => setErrorsOnly(false)} aria-label={T.filters.clear} className="grid h-5 w-5 place-items-center rounded-full hover:bg-red-100 dark:hover:bg-red-500/20">
                  <X className="h-3 w-3" />
                </button>
              </span>
            ) : null}
            <label className="relative ml-auto">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary-light" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={T.search}
                aria-label={T.search}
                className="w-56 rounded-full border border-gray-200 bg-white py-1.5 pl-9 pr-3 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-panel-line dark:bg-panel-dark dark:text-text-primary-dark"
              />
            </label>
          </div>
        ) : null}

        {/* Main pane: the page stays put, the pane scrolls */}
        <div className="h-[calc(100dvh-300px)] min-h-[420px]">
          {loading ? (
            showSkeleton ? <GridSkeleton /> : <div className="h-full" />
          ) : !entry.columns.length ? (
            <EmptyNote title={T.grid.noColumns} hint={T.grid.noColumnsHint} />
          ) : narrow && view === "grid" ? (
            <PhoneEntry rows={shownRows} cols={shownCols} onOpenDrawer={(cid, col) => setDrawer({ cardId: cid, colId: col })} />
          ) : view === "comments" ? (
            <MyCommentsView rows={entry.rows} aiAllowed={ai.allowed} onOpenDrawer={(cid, col) => setDrawer({ cardId: cid, colId: col })} onAiDraft={(t) => setAiTargets(t)} />
          ) : view === "card" ? (
            <CardFillIn
              rows={shownRows.length ? shownRows : entry.rows}
              cardId={cardId ?? entry.rows.find((r) => r.missing > 0)?.report_card_id ?? entry.rows[0]?.report_card_id ?? null}
              onCardChange={setCardId}
              onOpenDrawer={(cid, col) => setDrawer({ cardId: cid, colId: col })}
            />
          ) : shownRows.length === 0 || shownCols.length === 0 ? (
            <EmptyNote
              title={T.grid.none}
              hint={T.grid.noneHint}
              action={
                filtered ? (
                  <Pill
                    onClick={() => {
                      setMissingOnly(false);
                      setMine(false);
                      setQuery("");
                      setFocusReq(null);
                      setErrorsOnly(false);
                    }}
                  >
                    {T.filters.clear}
                  </Pill>
                ) : undefined
              }
            />
          ) : (
            <DataGrid
              rows={shownRows}
              cols={shownCols}
              duplicates={duplicates}
              focusColumn={focusReq}
              missingByCol={missingByCol}
              aiAllowed={ai.allowed}
              onOpenDrawer={(cid, col) => setDrawer({ cardId: cid, colId: col })}
              onPastePlan={setPaste}
              onApplyAll={setApplyCol}
              onAiDraftColumn={(col) => setAiTargets(emptyComments([col]))}
            />
          )}
        </div>
        {view === "grid" && !narrow && !loading ? (
          <p className="flex items-center gap-1.5 text-[11px] text-text-secondary-light dark:text-text-secondary-dark">
            <Keyboard className="h-3.5 w-3.5" /> {T.grid.keyboardHelp}
          </p>
        ) : null}
      </div>

      <CommentDrawer
        target={drawer}
        rows={shownRows.length ? shownRows : entry.rows}
        cols={entry.columns}
        duplicates={duplicates}
        aiAllowed={ai.allowed}
        aiReason={ai.reason}
        onNavigate={setDrawer}
        onClose={() => setDrawer(null)}
        onWaive={setWaiveTarget}
      />
      <WaiverDialog target={waiveCol && waiveRow ? { label: waiveCol.label, name: waiveRow.name ?? "" } : null} onConfirm={confirmWaiver} onClose={() => setWaiveTarget(null)} />
      <PastePreviewDialog
        plan={paste}
        onClose={() => setPaste(null)}
        onApply={async (plan) => {
          setPaste(null);
          await runBulk(
            plan.changes.map((c) => ({ cardId: c.cardId, colId: c.colId, value: c.to })),
            T.bulk.saved,
          );
        }}
      />
      <ApplyAllDialog col={applyCol} rows={shownRows} onClose={() => setApplyCol(null)} onApply={(edits) => runBulk(edits, T.bulk.saved)} />
      <AiDraftDialog open={!!aiTargets} count={aiTargets?.length ?? 0} progress={aiProgress} onStart={(tone) => void startAi(tone)} onClose={() => setAiTargets(null)} />
      <ImportDialog
        open={importOpen}
        cycleId={props.cycleId}
        labelOf={labelOf}
        onClose={() => setImportOpen(false)}
        onCommitted={() => entry.reload()}
        undoImport={undoImport}
      />
    </DataEntryContext.Provider>
  );
}

function FilterToggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => onChange(!on)}
      className={`rounded-full border px-3 py-1 text-xs font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
        on ? "border-blue-600 bg-blue-600 text-white" : "border-gray-200 text-text-secondary-light hover:bg-gray-50 dark:border-panel-line dark:text-text-secondary-dark dark:hover:bg-panel-raised"
      }`}
    >
      {label}
    </button>
  );
}
