/**
 * The release and access part of the report card settings page: which students
 * count in class figures, who can open a published card (school default ->
 * this year -> this term -> grade -> class, each inheriting from the one
 * above), per-student holds and the
 * history of every change. Each switch saves as soon as it is changed.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { AlertCircle, CheckCheck, History, RotateCcw, Send, UserCheck } from "lucide-react";
import { toast } from "react-toastify";
import Select from "../../ui/Select";
import { Skeleton } from "../../ui/Skeleton";
import { toastWithUndo } from "../../ui/UndoToast";
import TermYearSelect from "../TermYearSelect";
import { Chip, InfoTip, Switch } from "../controls/primitives";
import { useTermYearSelector } from "../../../hooks/useTermYearSelector";
import type { ReleaseField, ReleaseSource } from "../../../services/reportCardWorkflowApi";
import { RELEASE_COPY, ReportCardControlsApi, controlsError, type ReleaseOverview, type ReleasePeriodLevel, type ReleaseScope, type ScopeValues } from "../../../services/reportCardControlsApi";
import { GHOST_BTN, HINT, LABEL, PANEL, SMALL_BTN, Section } from "./parts";
import StudentAccessGrid from "./StudentAccessGrid";
import ControlHistory from "./ControlHistory";

const AUDIENCE_FIELDS: ReleaseField[] = ["audience_student", "audience_parent", "audience_teacher", "student_download"];
const NO_PERMISSION = "You don't have permission to change this";

const NO_OWN = { complete_marks_only: null, audience_student: null, audience_parent: null, audience_teacher: null, student_download: null } as ScopeValues;

const ALL_FROM_SCHOOL: Record<ReleaseField, ReleaseSource> = { complete_marks_only: "school", audience_student: "school", audience_parent: "school", audience_teacher: "school", student_download: "school" };

/** The year's and the term's own values (none against a server that has no such level). */
const periodOwnOf = (o: ReleaseOverview) => ({ year: o.period?.year.own ?? NO_OWN, term: o.period?.term.own ?? NO_OWN });

/** The overview after one value changed: every level below it follows. */
function withChange(o: ReleaseOverview, scope: ReleaseScope, id: number | null, field: ReleaseField, value: boolean | null): ReleaseOverview {
  const school = scope === "school" && typeof value === "boolean" ? { ...o.school, [field]: value } : o.school;
  const before = periodOwnOf(o);
  const yearOwn = scope === "year" ? { ...before.year, [field]: value } : before.year;
  const termOwn = scope === "term" ? { ...before.term, [field]: value } : before.term;
  // What the school says for this term, before any grade or class: term, else year, else default.
  const yv = yearOwn[field];
  const tv = termOwn[field];
  const base: { value: boolean; source: ReleaseSource } = tv != null ? { value: tv, source: "term" } : yv != null ? { value: yv, source: "year" } : { value: school[field], source: "school" };
  const level = (prev: ReleasePeriodLevel | undefined, own: ScopeValues, v: boolean, source: ReleaseSource): ReleasePeriodLevel => ({
    own,
    effective: { ...(prev?.effective ?? school), [field]: v },
    sources: { ...(prev?.sources ?? ALL_FROM_SCHOOL), [field]: source },
  });
  const period = {
    year: level(o.period?.year, yearOwn, yv ?? school[field], yv != null ? "year" : "school"),
    term: level(o.period?.term, termOwn, base.value, base.source),
  };
  const grades = o.grades.map((g) => {
    const own = scope === "grade" && g.grade_id === id ? { ...g.own, [field]: value } : g.own;
    const v = own[field];
    const source: ReleaseSource = v != null ? "grade" : base.source;
    return { ...g, own, effective: { ...g.effective, [field]: v ?? base.value }, sources: { ...g.sources, [field]: source } };
  });
  const gradeOwn = new Map(grades.map((g) => [g.grade_id, g.own]));
  const classes = o.classes.map((c) => {
    const own = scope === "class_group" && c.class_group_id === id ? { ...c.own, [field]: value } : c.own;
    const fromGrade = c.grade_id != null ? (gradeOwn.get(c.grade_id)?.[field] ?? null) : null;
    const v = own[field];
    const source: ReleaseSource = v != null ? "class_group" : fromGrade != null ? "grade" : base.source;
    return { ...c, own, effective: { ...c.effective, [field]: v ?? fromGrade ?? base.value }, sources: { ...c.sources, [field]: source } };
  });
  return { ...o, school, period, grades, classes };
}

const SOURCE_TEXT: Record<ReleaseSource, string> = {
  class_group: "From the class",
  grade: "From the grade",
  term: "From this term",
  year: "From this year",
  school: "From the school default",
};

const SEGMENT =
  "inline-flex min-h-10 flex-1 items-center justify-center whitespace-nowrap rounded-full px-4 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 sm:flex-none";

const SCOPES: Array<{ key: ReleaseScope; label: string }> = [
  { key: "school", label: "School default" },
  { key: "year", label: "This year" },
  { key: "term", label: "This term" },
  { key: "grade", label: "Grade" },
  { key: "class_group", label: "Class" },
];

interface Row {
  value: boolean;
  /** Has its own value here (always true for the school). */
  own: boolean;
  source: ReleaseSource;
}

/** One setting at the chosen scope: label, help, where its value comes from, reset and the switch. */
function SettingRow({
  field,
  row,
  scope,
  busy,
  disabledReason,
  canReset,
  note,
  onChange,
  onReset,
}: {
  field: ReleaseField;
  row: Row;
  scope: ReleaseScope;
  busy: boolean;
  disabledReason: string | null;
  canReset: boolean;
  note?: string | null;
  onChange: (next: boolean) => void;
  onReset: () => void;
}) {
  const copy = RELEASE_COPY[field];
  return (
    <li
      data-testid={`release-row-${field}`}
      className={`flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border p-4 transition-colors ${
        row.value ? "border-blue-200 bg-blue-50/60 dark:border-blue-500/30 dark:bg-blue-500/[0.07]" : "border-gray-200 dark:border-white/10"
      }`}
    >
      <div className="min-w-0 flex-1 basis-48">
        <div className="flex flex-wrap items-center gap-x-1 gap-y-1">
          {/* The "?" stays beside its label when the label wraps. */}
          <span className="flex min-w-0 items-start gap-1">
            <p className="min-w-0 text-sm font-medium text-gray-900 dark:text-gray-100">{copy.label}</p>
            <InfoTip text={copy.tip} label={`About: ${copy.label}`} className="-mt-0.5" />
          </span>
          {scope !== "school" ? (
            <Chip tone={row.own ? "blue" : "gray"} testId={`release-source-${field}`}>
              {row.own ? "Own setting" : SOURCE_TEXT[row.source]}
            </Chip>
          ) : null}
        </div>
        <p className={`mt-0.5 ${HINT}`}>{copy.hint}</p>
        {note ? (
          <p className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-300" data-testid={`release-note-${field}`}>
            {note}
          </p>
        ) : null}
      </div>
      {/* On a phone the switch stays on the right, like the switches of the other sections. */}
      <div className="ml-auto flex flex-none items-center gap-3">
        {scope !== "school" && row.own ? (
          <button type="button" onClick={onReset} disabled={!canReset || busy} className={SMALL_BTN} data-testid={`release-reset-${field}`} title="Remove this own setting and follow the level above">
            <RotateCcw className="h-3.5 w-3.5" aria-hidden /> Reset
          </button>
        ) : null}
        <Switch checked={row.value} onChange={onChange} label={copy.label} busy={busy} disabled={!!disabledReason} disabledReason={disabledReason ?? undefined} testId={`release-switch-${field}`} />
      </div>
    </li>
  );
}

function RowsSkeleton({ rows }: { rows: number }) {
  return (
    <div className="space-y-3" data-testid="release-skeleton">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-[4.5rem] w-full rounded-2xl" />
      ))}
    </div>
  );
}

/** Which of its sections show: the page keeps this mounted and tells it the tab that is open. */
export type ReleaseView = "marks" | "access" | "history" | "none";

export default function ReleaseControls({ onHolds, view = "all" }: { onHolds?: (count: number) => void; view?: ReleaseView | "all" }) {
  const shows = (v: ReleaseView) => view === "all" || view === v;
  const sel = useTermYearSelector();
  const { term, academicYear } = sel;
  const [params] = useSearchParams();
  const wantedClass = useRef<number | null>(Number(params.get("class")) > 0 ? Number(params.get("class")) : null);

  const [overview, setOverview] = useState<ReleaseOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState<Set<string>>(new Set());
  // The newest overview, for an Undo pressed from a toast of an earlier render.
  const latest = useRef(overview);
  latest.current = overview;
  const saving = useRef(new Set<string>());
  const [historyTick, setHistoryTick] = useState(0);

  const [scope, setScope] = useState<ReleaseScope>(wantedClass.current ? "class_group" : "school");
  const [gradeId, setGradeId] = useState<number | null>(null);
  const [classId, setClassId] = useState<number | null>(wantedClass.current);
  const [accessClassId, setAccessClassId] = useState<number | null>(wantedClass.current);

  useEffect(() => {
    if (!term || !academicYear) return;
    let live = true;
    setLoading(true);
    setError(null);
    ReportCardControlsApi.overview({ term, academic_year: academicYear })
      .then((o) => {
        if (!live) return;
        setOverview(o);
        // A class or grade that is not in this term's list can't stay picked.
        setClassId((id) => (id != null && o.classes.some((c) => c.class_group_id === id) ? id : null));
        setAccessClassId((id) => (id != null && o.classes.some((c) => c.class_group_id === id) ? id : null));
        setGradeId((id) => (id != null && o.grades.some((g) => g.grade_id === id) ? id : null));
      })
      .catch((e) => {
        if (!live) return;
        const msg = controlsError(e, "Couldn't load the release settings.");
        setOverview(null);
        setError(msg);
        toast.error(msg);
      })
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [term, academicYear, reload]);

  /** After a hold changed: fresh counts, without a skeleton. */
  const refreshQuietly = useCallback(() => {
    setHistoryTick((n) => n + 1);
    if (!term || !academicYear) return;
    ReportCardControlsApi.overview({ term, academic_year: academicYear })
      .then((o) => setOverview(o))
      .catch(() => undefined);
  }, [term, academicYear]);

  const holdCount = useMemo(() => (overview?.classes ?? []).reduce((n, c) => n + c.counts.view_held + c.counts.download_held + c.counts.print_held, 0), [overview]);
  useEffect(() => {
    onHolds?.(holdCount);
  }, [holdCount]); // eslint-disable-line react-hooks/exhaustive-deps

  const grade = overview?.grades.find((g) => g.grade_id === gradeId) ?? null;
  const klass = overview?.classes.find((c) => c.class_group_id === classId) ?? null;
  const scopeId = scope === "grade" ? gradeId : scope === "class_group" ? classId : null;
  const picked = scope === "school" || scope === "year" || scope === "term" || (scope === "grade" ? !!grade : !!klass);
  const wholeSchool = scope === "school" || scope === "year" || scope === "term";
  const where =
    scope === "school" ? "the school default" : scope === "year" ? `the whole school in ${academicYear}` : scope === "term" ? `the whole school in ${term}` : scope === "grade" ? (grade?.name ?? "the grade") : (klass?.name ?? "the class");
  const published = scope === "grade" ? (grade?.published ?? 0) : scope === "class_group" ? (klass?.counts.published ?? 0) : 1;
  const unit = scope === "grade" ? "grade" : "class";

  const rowOf = (field: ReleaseField): Row | null => {
    if (!overview) return null;
    if (scope === "school") return { value: overview.school[field], own: true, source: "school" };
    if (scope === "year" || scope === "term") {
      const level = overview.period?.[scope];
      return level ? { value: level.effective[field], own: level.own[field] != null, source: level.sources[field] } : { value: overview.school[field], own: false, source: "school" };
    }
    const at = scope === "grade" ? grade : klass;
    return at ? { value: at.effective[field], own: at.own[field] != null, source: at.sources[field] } : null;
  };
  const ownOf = (o: ReleaseOverview, s: ReleaseScope, id: number | null, field: ReleaseField): boolean | null =>
    s === "school" ? o.school[field] : s === "year" || s === "term" ? periodOwnOf(o)[s][field] : s === "grade" ? (o.grades.find((g) => g.grade_id === id)?.own[field] ?? null) : (o.classes.find((c) => c.class_group_id === id)?.own[field] ?? null);

  /** Save one value at a scope: shown at once, rolled back if the server refuses. */
  const change = async (s: ReleaseScope, id: number | null, label: string, field: ReleaseField, next: boolean | null, undoing = false) => {
    const now = latest.current;
    if (!now || !term || !academicYear) return;
    const key = `${s}:${id ?? 0}:${field}`;
    if (saving.current.has(key)) return;
    const previous = ownOf(now, s, id, field);
    if (previous === next) return;
    saving.current.add(key);
    setBusy((b) => new Set(b).add(key));
    setOverview((o) => (o ? withChange(o, s, id, field, next) : o));
    try {
      await ReportCardControlsApi.saveRelease({ scope: s, ...(s === "grade" || s === "class_group" ? { scope_id: id } : {}), term, academic_year: academicYear, settings: { [field]: next } });
      const name = RELEASE_COPY[field].label;
      const message = next === null ? `"${name}" of ${label} follows the level above again.` : `"${name}" turned ${next ? "on" : "off"} for ${label}.`;
      if (undoing) toast.success(`Undone. ${message}`);
      else toastWithUndo(message, () => void change(s, id, label, field, previous, true));
      setHistoryTick((n) => n + 1);
    } catch (e) {
      setOverview((o) => (o ? withChange(o, s, id, field, previous) : o));
      toast.error(controlsError(e, "Couldn't save this setting."));
    } finally {
      saving.current.delete(key);
      setBusy((b) => {
        const n = new Set(b);
        n.delete(key);
        return n;
      });
    }
  };

  const renderRow = (field: ReleaseField) => {
    const row = rowOf(field);
    if (!row || !overview) return null;
    const allowed = overview.can[field];
    const waiting = !wholeSchool && field !== "complete_marks_only" && published === 0;
    const waitText = `Available once a report card of this ${unit} is published`;
    return (
      <SettingRow
        key={field}
        field={field}
        row={row}
        scope={scope}
        busy={busy.has(`${scope}:${scopeId ?? 0}:${field}`)}
        disabledReason={!allowed ? NO_PERMISSION : waiting ? waitText : null}
        canReset={allowed}
        note={!allowed ? NO_PERMISSION : null}
        onChange={(next) => void change(scope, scopeId, where, field, next)}
        onReset={() => void change(scope, scopeId, where, field, null)}
      />
    );
  };

  const failed = (
    <div className="flex flex-col items-center gap-3 py-6 text-center" data-testid="release-error">
      <AlertCircle className="h-7 w-7 text-red-500" aria-hidden />
      <p className="text-sm text-gray-600 dark:text-gray-400">{error}</p>
      <button type="button" onClick={() => setReload((n) => n + 1)} className={GHOST_BTN}>
        <RotateCcw className="h-4 w-4" aria-hidden /> Try again
      </button>
    </div>
  );
  const pickFirst = (
    <p className="rounded-2xl border border-dashed border-gray-300 p-5 text-center text-sm text-gray-600 dark:border-white/15 dark:text-gray-400" data-testid="release-pick-first">
      {scope === "grade" ? "Pick a grade above to see and change its settings." : "Pick a class above to see and change its settings."}
    </p>
  );
  const body = (fields: ReleaseField[]) => (loading || !term ? <RowsSkeleton rows={fields.length} /> : error || !overview ? failed : !picked ? pickFirst : <ul className="space-y-3">{fields.map(renderRow)}</ul>);

  const classes = overview?.classes ?? [];
  const completeCount = classes.filter((c) => c.effective.complete_marks_only).length;
  const overrides = overview ? overview.grades.filter((g) => AUDIENCE_FIELDS.some((f) => g.own[f] != null)).length + classes.filter((c) => AUDIENCE_FIELDS.some((f) => c.own[f] != null)).length : 0;

  return (
    <div className="space-y-5" hidden={view === "none"}>
      {/* The period and the level the two sections below work on */}
      <div className={`${PANEL} space-y-4 p-4 sm:p-5`} data-testid="scope-bar">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-gray-900 dark:text-gray-50">{view === "history" ? "Changes of this term" : view === "marks" ? "Who counts in the class" : "Release and access"}</p>
            <p className={`mt-0.5 ${HINT}`}>{view === "history" ? "Pick the term to look at." : "For one term. Saved as soon as you change it."}</p>
          </div>
          <TermYearSelect years={sel.years} terms={sel.terms} academicYear={academicYear} term={term} onAcademicYearChange={sel.setAcademicYear} onTermChange={sel.setTerm} disabled={sel.loading} />
        </div>
        <div className="flex flex-wrap items-center gap-3 border-t border-gray-100 pt-4 dark:border-panel-line" hidden={view === "history"}>
          <div className="flex items-center gap-1">
            <span className={LABEL}>Settings for</span>
            <InfoTip
              text="The school default applies to every year and class. The school can have its own value for this year, and for this term. A grade can have its own value, and a class its own on top of that. Where a class has none, it follows its grade, then this term, then this year, then the school default."
              label="About levels"
            />
          </div>
          <div role="group" aria-label="Level" className="flex w-full gap-1 overflow-x-auto rounded-full border border-gray-200 bg-gray-50 p-1 dark:border-white/10 dark:bg-white/[0.04] sm:w-auto">
            {SCOPES.map((s) => (
              <button
                key={s.key}
                type="button"
                aria-pressed={scope === s.key}
                data-testid={`scope-${s.key}`}
                onClick={() => setScope(s.key)}
                className={`${SEGMENT} ${scope === s.key ? "bg-blue-600 text-white" : "text-gray-600 hover:bg-blue-50 hover:text-blue-700 dark:text-gray-300 dark:hover:bg-white/10 dark:hover:text-blue-300"}`}
              >
                {s.label}
              </button>
            ))}
          </div>
          {scope === "grade" ? (
            <Select
              variant="outline"
              className="w-full sm:w-56"
              value={gradeId != null ? String(gradeId) : ""}
              onValueChange={(v) => setGradeId(Number(v) || null)}
              disabled={!overview || overview.grades.length === 0}
              aria-label="Grade"
              placeholder="Pick a grade"
            >
              {(overview?.grades ?? []).map((g) => (
                <option key={g.grade_id} value={String(g.grade_id)}>
                  {g.name}
                </option>
              ))}
            </Select>
          ) : null}
          {scope === "class_group" ? (
            <Select
              variant="outline"
              className="w-full sm:w-56"
              value={classId != null ? String(classId) : ""}
              onValueChange={(v) => {
                const id = Number(v) || null;
                setClassId(id);
                setAccessClassId((cur) => cur ?? id);
              }}
              disabled={!overview || classes.length === 0}
              aria-label="Class"
              placeholder="Pick a class"
            >
              {classes.map((c) => (
                <option key={c.class_group_id} value={String(c.class_group_id)}>
                  {c.name}
                </option>
              ))}
            </Select>
          ) : null}
        </div>
      </div>

      <div hidden={!shows("marks")}>
      <Section
        id="marks-completeness"
        icon={<CheckCheck className="h-5 w-5" aria-hidden />}
        title="Marks completeness"
        hint="Decide whether a student with a mark still missing counts in the class average and positions."
      >
        {body(["complete_marks_only"])}
        {overview && !loading && !error ? (
          <p className={`mt-3 ${HINT}`} data-testid="complete-count" aria-live="polite">
            {classes.length === 0
              ? "No class with students this term yet."
              : `${completeCount} of ${classes.length} ${classes.length === 1 ? "class counts" : "classes count"} only students with all marks.`}
          </p>
        ) : null}
      </Section>
      </div>

      <div hidden={!shows("access")}>
      <Section
        id="release"
        icon={<Send className="h-5 w-5" aria-hidden />}
        title="Release and audiences"
        hint="Approving and publishing make a card official. These switches decide who can open it."
      >
        {overview && !loading && !error && picked && !wholeSchool && published === 0 ? (
          <p className="mb-3 flex items-start gap-1.5 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300" data-testid="release-waiting">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 flex-none" aria-hidden />
            No report card of this {unit} is published yet. Approve and publish the cards first, then choose who sees them. Until then it follows the level above.
          </p>
        ) : null}
        {body(AUDIENCE_FIELDS)}
        {overview && !loading && !error && (scope === "year" || scope === "term") ? (
          <p className={`mt-3 ${HINT}`} data-testid="period-note">
            {scope === "year" ? `Applies to every term of ${academicYear}, unless a term has its own setting.` : `Applies to ${term} of ${academicYear} only.`} A grade or class with its own setting keeps it. Other years and terms
            are not changed.
          </p>
        ) : null}
        {overview && !loading && !error && scope === "school" ? (
          <p className={`mt-3 ${HINT}`} data-testid="override-count">
            {overrides === 0 ? "Every grade and class follows the school default." : `${overrides} ${overrides === 1 ? "grade or class has" : "grades or classes have"} their own setting.`}
          </p>
        ) : null}
      </Section>
      </div>

      <div hidden={!shows("access")}>
      <Section
        id="access"
        icon={<UserCheck className="h-5 w-5" aria-hidden />}
        title="Student access"
        hint="Hold back one student's card without changing the rest of the class. A switch that is on means it is allowed."
      >
        {loading || !term ? (
          <RowsSkeleton rows={3} />
        ) : error || !overview ? (
          failed
        ) : (
          <StudentAccessGrid term={term} academicYear={academicYear} classes={classes} classId={accessClassId} onClassChange={setAccessClassId} onChanged={refreshQuietly} />
        )}
      </Section>
      </div>

      <div hidden={!shows("history")}>
      <Section id="history" icon={<History className="h-5 w-5" aria-hidden />} title="Change history" hint="Who changed which switch or hold this term, newest first.">
        {!term ? <RowsSkeleton rows={3} /> : <ControlHistory term={term} academicYear={academicYear} classes={classes} grades={overview?.grades ?? []} refreshKey={historyTick} />}
      </Section>
      </div>
    </div>
  );
}
