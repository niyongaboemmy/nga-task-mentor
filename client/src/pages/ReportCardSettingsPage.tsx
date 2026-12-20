import { useEffect, useMemo, useRef, useState, Fragment } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowRight,
  Award,
  BadgeCheck,
  BarChart3,
  BookOpen,
  FileText,
  Gauge,
  GraduationCap,
  Heart,
  History,
  LayoutTemplate,
  ListOrdered,
  Plus,
  RotateCcw,
  Scale,
  Send,
  Settings2,
  SlidersHorizontal,
  Target,
  Trash2,
  Trophy,
  UserCheck,
  X,
} from "lucide-react";
import { toast } from "react-toastify";
import { PageHeader } from "../components/ui/PageHeader";
import { Skeleton } from "../components/ui/Skeleton";
import Select from "../components/ui/Select";
import CardLogoCard from "../components/ReportCard/settings/CardLogoCard";
import CardPreviewMini from "../components/ReportCard/settings/CardPreviewMini";
import ReleaseControls, { type ReleaseView } from "../components/ReportCard/settings/ReleaseControls";
import SubjectTermsPanel from "../components/ReportCard/settings/SubjectTermsPanel";
import SubjectWeightsList from "../components/ReportCard/settings/SubjectWeightsList";
import {
  Errors,
  GHOST_BTN,
  HINT,
  ICON_BTN,
  INPUT,
  LABEL,
  PANEL,
  PageSkeleton,
  SaveBar,
  ScaleBar,
  Section,
  SettingsTabs,
  SliderField,
  Toggle,
  WeightBar,
  type SettingsTab,
} from "../components/ReportCard/settings/parts";
import { CourseApiService } from "../services/courseApi";
import type { GradeBand } from "../services/reportCardApi";
import {
  NGA_BANDS,
  ReportCardWorkflowApi,
  apiMessage,
  type ReportCardScheme,
} from "../services/reportCardWorkflowApi";

/**
 * School report card settings (REPORT_CARDS_APPROVE): the card logo
 * (CardLogoCard, PUT /report-cards/card-logo), the grading scale
 * (PUT /settings/grading) and the scheme — weights, pass mark, behaviour
 * attributes, subject groups and what the card shows (PUT /report-cards/scheme).
 * The checks here mirror the server's (services/tenantSettings.ts).
 *
 * Five sections, one open at a time (?tab=, or an old #section link):
 *   subjects  which subjects are on the card, term by term
 *   marks     how a mark is built for the school's template (Normal: the four
 *             shares; TVET: FA + CA + IA out of each module's own weight), the
 *             pass mark, competence, the grading scale, who counts
 *   card      the logo and what every card shows, with a live sample
 *   access    who can open a published card, and holds
 *   history   who changed what
 */

type Category = "CW" | "HW" | "MD" | "EOT";
const CATEGORIES: Array<{ key: Category; label: string; tip: string }> = [
  { key: "CW", label: "Class work", tip: "Quizzes, exercises and other work done in class." },
  { key: "HW", label: "Home work", tip: "Assignments and other work done at home." },
  { key: "MD", label: "Mid-term", tip: "The mid-term test or exam." },
  { key: "EOT", label: "End of term", tip: "The end-of-term exam. It usually carries the largest share." },
];

interface BandRow {
  key: number;
  min: string;
  letter: string;
  remark: string;
}

interface SchemeForm {
  weights: Record<Category, string>;
  pass_mark: string;
  attributes: Array<{ key: number; name: string }>;
  groups: Array<{ key: number; name: string; subject_ids: number[] }>;
  show_position: boolean;
  show_class_average: boolean;
  show_subject_teacher: boolean;
  head_title: string;
  require_distinct_approver: boolean;
  show_subject_rank: boolean;
  show_competence: boolean;
  thresholds: { specific: string; general: string; complementary: string };
  /** TVET: the weight of a module that has none of its own. Absent when the server sent no TVET options. */
  default_module_weight?: string;
}

interface SubjectOption {
  id: number;
  name: string;
}

let nextKey = 1;
const key = () => nextKey++;

const num = (s: string) => (s.trim() === "" ? NaN : Number(s));

// ─── Validation (mirrors the server) ─────────────────────────────────────────

/** Problems with the band rows; empty when the server will accept them. */
// eslint-disable-next-line react-refresh/only-export-components
export function validateBands(rows: Array<{ min: string; letter: string; remark: string }>): string[] {
  const errors: string[] = [];
  if (rows.length === 0) return ["Add at least one grade band."];
  if (rows.length > 20) errors.push("Use at most 20 grade bands.");
  const mins: number[] = [];
  rows.forEach((r, i) => {
    const n = i + 1;
    const min = num(r.min);
    if (!Number.isFinite(min) || min < 0 || min > 100) errors.push(`Row ${n}: the minimum must be between 0 and 100.`);
    else mins.push(min);
    const letter = r.letter.trim();
    if (!letter) errors.push(`Row ${n}: give a letter.`);
    else if (letter.length > 4) errors.push(`Row ${n}: the letter is at most 4 characters.`);
    if (r.remark.trim().length > 40) errors.push(`Row ${n}: the remark is at most 40 characters.`);
  });
  if (new Set(mins).size !== mins.length) errors.push("Each band needs a different minimum.");
  if (mins.length === rows.length && !mins.includes(0)) errors.push("One band must start at 0 so every score gets a grade.");
  return errors;
}

/** Problems with the scheme form; empty when the server will accept it. */
// eslint-disable-next-line react-refresh/only-export-components
export function validateScheme(f: SchemeForm): string[] {
  const errors: string[] = [];
  let sum = 0;
  for (const c of CATEGORIES) {
    const w = num(f.weights[c.key]);
    if (!Number.isFinite(w) || w < 0 || w > 100) errors.push(`The ${c.key} weight must be between 0 and 100.`);
    else sum += w;
  }
  if (errors.length === 0 && Math.abs(sum - 100) > 0.001) errors.push(`Category weights must add up to 100 (they add up to ${sum}).`);
  const pass = num(f.pass_mark);
  if (!Number.isFinite(pass) || pass < 0 || pass > 100) errors.push("The pass mark must be between 0 and 100.");
  const names = f.attributes.map((a) => a.name.trim());
  if (names.some((n) => !n)) errors.push("Every behaviour attribute needs a name (or remove the empty one).");
  const filled = names.filter(Boolean);
  if (filled.length === 0 || filled.length > 16) errors.push("Give between 1 and 16 behaviour attributes.");
  if (filled.some((n) => n.length > 100)) errors.push("Attribute names are at most 100 characters.");
  if (new Set(filled.map((n) => n.toLowerCase())).size !== filled.length) errors.push("Attribute names must be different from each other.");
  if (f.groups.length > 10) errors.push("Use at most 10 subject groups.");
  f.groups.forEach((g, i) => {
    const name = g.name.trim();
    if (!name || name.length > 60) errors.push(`Subject group ${i + 1} needs a name of at most 60 characters.`);
  });
  if (f.head_title.trim().length > 60) errors.push("The head of school title is at most 60 characters.");
  for (const k of ["specific", "general", "complementary"] as const) {
    const t = num(f.thresholds[k]);
    if (!Number.isFinite(t) || t < 0 || t > 100) errors.push(`The competence mark for ${k} modules must be between 0 and 100.`);
  }
  if (f.default_module_weight != null) {
    const w = num(f.default_module_weight);
    if (!Number.isFinite(w) || w < 1 || w > 1000) errors.push("The default module weight must be between 1 and 1000.");
  }
  return errors;
}

const toForm = (s: ReportCardScheme): SchemeForm => ({
  weights: {
    CW: String(s.category_weights?.CW ?? 0),
    HW: String(s.category_weights?.HW ?? 0),
    MD: String(s.category_weights?.MD ?? 0),
    EOT: String(s.category_weights?.EOT ?? 0),
  },
  pass_mark: String(s.pass_mark ?? 50),
  attributes: (s.attributes ?? []).map((name) => ({ key: key(), name })),
  groups: (s.subject_groups ?? []).map((g) => ({ key: key(), name: g.name, subject_ids: [...(g.subject_ids ?? [])] })),
  show_position: !!s.show_position,
  show_class_average: !!s.show_class_average,
  show_subject_teacher: !!s.show_subject_teacher,
  head_title: s.head_title ?? "",
  require_distinct_approver: !!s.require_distinct_approver,
  show_subject_rank: s.show_subject_rank !== false,
  show_competence: s.show_competence !== false,
  thresholds: {
    specific: String(s.competence_thresholds?.specific ?? 70),
    general: String(s.competence_thresholds?.general ?? 50),
    complementary: String(s.competence_thresholds?.complementary ?? 50),
  },
  ...(s.tvet?.default_module_weight != null ? { default_module_weight: String(s.tvet.default_module_weight) } : {}),
});

const fromForm = (f: SchemeForm): ReportCardScheme => ({
  category_weights: { CW: num(f.weights.CW), HW: num(f.weights.HW), MD: num(f.weights.MD), EOT: num(f.weights.EOT) },
  pass_mark: num(f.pass_mark),
  attributes: f.attributes.map((a) => a.name.trim()).filter(Boolean),
  subject_groups: f.groups.map((g) => ({ name: g.name.trim(), subject_ids: g.subject_ids })),
  show_position: f.show_position,
  show_class_average: f.show_class_average,
  show_subject_teacher: f.show_subject_teacher,
  head_title: f.head_title.trim(),
  require_distinct_approver: f.require_distinct_approver,
  show_subject_rank: f.show_subject_rank,
  show_competence: f.show_competence,
  competence_thresholds: { specific: num(f.thresholds.specific), general: num(f.thresholds.general), complementary: num(f.thresholds.complementary) },
  ...(f.default_module_weight != null ? { tvet: { default_module_weight: num(f.default_module_weight) } as ReportCardScheme["tvet"] } : {}),
});

const toBandRows = (bands: GradeBand[]): BandRow[] =>
  [...bands].sort((a, b) => b.min - a.min).map((b) => ({ key: key(), min: String(b.min), letter: b.letter, remark: b.remark ?? "" }));

const BAND_GRID = "grid-cols-[4.25rem_4rem_minmax(0,1fr)_2.5rem] sm:grid-cols-[6rem_6rem_minmax(0,1fr)_2.5rem]";

type TabId = "subjects" | "marks" | "card" | "access" | "history";
const TAB_IDS: TabId[] = ["subjects", "marks", "card", "access", "history"];
/** The section ids older links point at (#access, #rc-bands…), and the tab each now lives in. */
const SECTION_TAB: Record<string, TabId> = {
  "rc-subjects": "subjects",
  "rc-bands": "marks",
  "rc-weights": "marks",
  "rc-module-weights": "marks",
  "rc-pass": "marks",
  "rc-competence": "marks",
  "marks-completeness": "marks",
  "rc-attributes": "card",
  "rc-groups": "card",
  "rc-display": "card",
  release: "access",
  access: "access",
  history: "history",
};

/** The blues the four shares are drawn in (pale to full, like WeightBar). */
const SHARE_TONE = ["rgba(37, 99, 235, 0.14)", "rgba(37, 99, 235, 0.43)", "rgba(37, 99, 235, 0.71)", "rgba(37, 99, 235, 1)"];

// ─── Page ────────────────────────────────────────────────────────────────────

export default function ReportCardSettingsPage() {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  const [bands, setBands] = useState<BandRow[]>([]);
  const savedBands = useRef("");
  const [savingBands, setSavingBands] = useState(false);

  const [form, setForm] = useState<SchemeForm | null>(null);
  const savedScheme = useRef("");
  const [savingScheme, setSavingScheme] = useState(false);

  const [subjects, setSubjects] = useState<SubjectOption[] | null>(null);
  const [subjectsState, setSubjectsState] = useState<"loading" | "ready" | "failed">("loading");
  const [manualIds, setManualIds] = useState<Record<number, string>>({});
  const [builder, setBuilder] = useState<"normal" | "tvet">("normal");

  useEffect(() => {
    let live = true;
    setLoading(true);
    setLoadError(null);
    ReportCardWorkflowApi.scheme()
      .then((res) => {
        if (!live) return;
        const rows = toBandRows(res.data.bands ?? []);
        const f = toForm(res.data.scheme);
        setBuilder(res.data.scheme.builder === "tvet" ? "tvet" : "normal");
        setBands(rows);
        savedBands.current = JSON.stringify(rows.map(({ min, letter, remark }) => [min, letter, remark]));
        setForm(f);
        savedScheme.current = JSON.stringify(fromForm(f));
        setManualIds(Object.fromEntries(f.groups.map((g) => [g.key, g.subject_ids.join(", ")])));
      })
      .catch((e) => {
        if (!live) return;
        const msg = apiMessage(e, "Couldn't load the report card settings.");
        setLoadError(msg);
        toast.error(msg);
      })
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [reload]);

  useEffect(() => {
    let live = true;
    setSubjectsState("loading");
    CourseApiService.getCourses()
      .then((res) => {
        if (!live) return;
        const list = (res.data ?? [])
          .map((c) => ({ id: Number(c.id), name: c.code ? `${c.title} (${c.code})` : c.title }))
          .filter((s) => Number.isInteger(s.id) && s.id > 0)
          .sort((a, b) => a.name.localeCompare(b.name));
        setSubjects(list);
        setSubjectsState(list.length ? "ready" : "failed");
      })
      .catch(() => live && setSubjectsState("failed"));
    return () => {
      live = false;
    };
  }, []);

  const subjectName = useMemo(() => new Map((subjects ?? []).map((s) => [s.id, s.name])), [subjects]);

  // ── Bands ──
  const bandErrors = useMemo(() => validateBands(bands), [bands]);
  const bandsDirty = JSON.stringify(bands.map(({ min, letter, remark }) => [min, letter, remark])) !== savedBands.current;
  const setBand = (k: number, patch: Partial<BandRow>) => setBands((rows) => rows.map((r) => (r.key === k ? { ...r, ...patch } : r)));

  const saveBands = async () => {
    if (bandErrors.length) {
      toast.error(bandErrors[0]);
      return;
    }
    setSavingBands(true);
    try {
      const res = await ReportCardWorkflowApi.saveBands(
        bands.map((b) => ({ min: num(b.min), letter: b.letter.trim(), remark: b.remark.trim() })),
      );
      const rows = toBandRows(res.bands ?? []);
      if (rows.length) setBands(rows);
      savedBands.current = JSON.stringify((rows.length ? rows : bands).map(({ min, letter, remark }) => [min, letter, remark]));
      toast.success("Grading scale saved.");
    } catch (e) {
      toast.error(apiMessage(e, "Couldn't save the grading scale."));
    } finally {
      setSavingBands(false);
    }
  };

  // ── Scheme ──
  const schemeErrors = useMemo(() => (form ? validateScheme(form) : []), [form]);
  const schemeDirty = !!form && JSON.stringify(fromForm(form)) !== savedScheme.current;
  const patch = (p: Partial<SchemeForm>) => setForm((f) => (f ? { ...f, ...p } : f));
  const weightSum = form
    ? CATEGORIES.reduce((s, c) => s + (Number.isFinite(num(form.weights[c.key])) ? num(form.weights[c.key]) : 0), 0)
    : 0;
  const weightsOk = Math.abs(weightSum - 100) < 0.001;

  const moveAttribute = (i: number, dir: -1 | 1) =>
    setForm((f) => {
      if (!f) return f;
      const list = [...f.attributes];
      const j = i + dir;
      if (j < 0 || j >= list.length) return f;
      [list[i], list[j]] = [list[j], list[i]];
      return { ...f, attributes: list };
    });

  const assigned = useMemo(() => new Set((form?.groups ?? []).flatMap((g) => g.subject_ids)), [form]);
  const setGroup = (k: number, p: Partial<SchemeForm["groups"][number]>) =>
    setForm((f) => (f ? { ...f, groups: f.groups.map((g) => (g.key === k ? { ...g, ...p } : g)) } : f));

  const saveScheme = async () => {
    if (!form) return;
    if (schemeErrors.length) {
      toast.error(schemeErrors[0]);
      return;
    }
    setSavingScheme(true);
    try {
      const res = await ReportCardWorkflowApi.saveScheme(fromForm(form));
      const f = res?.data?.scheme ? toForm(res.data.scheme) : form;
      setForm(f);
      savedScheme.current = JSON.stringify(fromForm(f));
      setManualIds(Object.fromEntries(f.groups.map((g) => [g.key, g.subject_ids.join(", ")])));
      toast.success("Report card settings saved.");
    } catch (e) {
      toast.error(apiMessage(e, "Couldn't save the report card settings."));
    } finally {
      setSavingScheme(false);
    }
  };

  // ── Tabs ──
  const [params, setParams] = useSearchParams();
  const { hash } = useLocation();
  const hashId = hash.replace(/^#/, "");
  const fromUrl = (TAB_IDS as string[]).includes(params.get("tab") ?? "") ? (params.get("tab") as TabId) : (SECTION_TAB[hashId] ?? "subjects");
  const [tab, setTab] = useState<TabId>(fromUrl);
  // A panel that loads data of its own is mounted the first time it is opened, then kept.
  const [opened, setOpened] = useState<Set<TabId>>(new Set([fromUrl]));
  const open = (id: TabId) => {
    setTab(id);
    setOpened((s) => (s.has(id) ? s : new Set(s).add(id)));
  };
  const pick = (id: string) => {
    open(id as TabId);
    const next = new URLSearchParams(params);
    next.set("tab", id);
    setParams(next, { replace: true });
  };
  const ready = !loading && !!form;
  // A link like /report-cards/settings?class=12#access opens that section's tab and scrolls to it.
  useEffect(() => {
    const target = SECTION_TAB[hashId];
    if (!ready || !target) return;
    open(target);
    const calm = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const frame = requestAnimationFrame(() => document.getElementById(hashId)?.scrollIntoView?.({ behavior: calm ? "auto" : "smooth", block: "start" }));
    return () => cancelAnimationFrame(frame);
  }, [ready, hashId]);

  const [holds, setHolds] = useState(0);
  const [subjectSummary, setSubjectSummary] = useState<{ on: number; total: number; term: string } | null>(null);
  const tvet = builder === "tvet";

  const MARKS_ERROR = /weight|pass mark|competence/i;
  const marksErrors = schemeErrors.filter((e) => MARKS_ERROR.test(e));
  const cardErrors = schemeErrors.filter((e) => !MARKS_ERROR.test(e));
  const shows = form
    ? [form.show_position, form.show_class_average, form.show_subject_teacher, form.show_subject_rank, ...(tvet ? [form.show_competence] : []), form.require_distinct_approver]
    : [];
  const ring = (() => {
    const r = 11;
    const c = 2 * Math.PI * r;
    const share = subjectSummary && subjectSummary.total ? subjectSummary.on / subjectSummary.total : 0;
    return (
      <svg width="28" height="28" viewBox="0 0 28 28" className="flex-none" aria-hidden>
        <circle cx="14" cy="14" r={r} fill="none" strokeWidth="4" className="stroke-gray-200 dark:stroke-white/10" />
        <circle cx="14" cy="14" r={r} fill="none" strokeWidth="4" strokeLinecap="round" strokeDasharray={`${share * c} ${c}`} transform="rotate(-90 14 14)" className="stroke-blue-600 transition-all duration-300 motion-reduce:transition-none dark:stroke-blue-400" />
      </svg>
    );
  })();
  const tabs: SettingsTab[] = [
    {
      id: "subjects",
      label: "Subjects",
      icon: <BookOpen className="h-4 w-4" aria-hidden />,
      visual: ring,
      value: subjectSummary ? `${subjectSummary.on} / ${subjectSummary.total}` : "",
    },
    {
      id: "marks",
      label: "Marks",
      icon: <Scale className="h-4 w-4" aria-hidden />,
      visual: (
        <span className="flex h-3 w-16 flex-none gap-0.5 overflow-hidden rounded-full" aria-hidden>
          {tvet || !form
            ? [1, 2, 3].map((i) => <span key={i} className="flex-1" style={{ background: SHARE_TONE[i] }} />)
            : CATEGORIES.map((c, i) => {
                const v = num(form.weights[c.key]);
                return v > 0 ? <span key={c.key} style={{ flex: `${v} 1 0`, background: SHARE_TONE[i] }} /> : null;
              })}
        </span>
      ),
      value: form && Number.isFinite(num(form.pass_mark)) ? `Pass ${num(form.pass_mark)}` : "",
      mark: marksErrors.length || bandErrors.length ? "error" : bandsDirty || schemeDirty ? "unsaved" : null,
    },
    {
      id: "card",
      label: "Card content",
      icon: <FileText className="h-4 w-4" aria-hidden />,
      visual: (
        <span className="flex flex-none gap-1" aria-hidden>
          {shows.map((on, i) => (
            <span key={i} className={`h-3 w-3 rounded-full border ${on ? "border-blue-600 bg-blue-600 dark:border-blue-400 dark:bg-blue-400" : "border-gray-300 dark:border-white/25"}`} />
          ))}
        </span>
      ),
      value: shows.length ? `${shows.filter(Boolean).length} / ${shows.length}` : "",
      mark: cardErrors.length ? "error" : schemeDirty ? "unsaved" : null,
    },
    {
      id: "access",
      label: "Access",
      icon: <Send className="h-4 w-4" aria-hidden />,
      visual: <UserCheck className="h-5 w-5 flex-none text-blue-600 dark:text-blue-400" aria-hidden />,
      value: holds ? `${holds} on hold` : "No holds",
      count: holds,
      countLabel: "holds on",
    },
    { id: "history", label: "History", icon: <History className="h-4 w-4" aria-hidden />, visual: <History className="h-5 w-5 flex-none text-blue-600 dark:text-blue-400" aria-hidden />, value: "Changes" },
  ];
  // "Marks completeness" is retired: a mark still missing never leaves a student out, so the Marks tab has no release switch.
  const releaseView: ReleaseView = tab === "access" || tab === "history" ? tab : "none";

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 md:p-6">
      <PageHeader
        back={{ to: "/report-cards", label: "Back to report cards" }}
        breadcrumb={[{ label: "Report cards", to: "/report-cards" }, { label: "Settings" }]}
        icon={<Settings2 className="h-6 w-6 text-blue-600 dark:text-blue-400" aria-hidden />}
        title="Report card settings"
        description="Subjects, marks, what the card shows, and who can open it."
      />

      {loading ? (
        <PageSkeleton />
      ) : loadError || !form ? (
        <div className={`${PANEL} flex flex-col items-center gap-3 p-8 text-center`}>
          <AlertCircle className="h-8 w-8 text-red-500" aria-hidden />
          <p className="text-sm text-gray-600 dark:text-gray-400">{loadError ?? "Couldn't load the report card settings."}</p>
          <button type="button" onClick={() => setReload((n) => n + 1)} className={GHOST_BTN}>
            <RotateCcw className="h-4 w-4" aria-hidden /> Try again
          </button>
        </div>
      ) : (
        <>
          <SettingsTabs tabs={tabs} active={tab} onPick={pick} />

          {/* ── Subjects: on or off, term by term ── */}
          <div hidden={tab !== "subjects"} data-testid="tab-panel-subjects">
            {opened.has("subjects") ? <SubjectTermsPanel onSummary={setSubjectSummary} /> : null}
          </div>

          {/* ── Marks: what follows the school's template ── */}
          <div hidden={tab !== "marks"} className="space-y-5" data-testid="tab-panel-marks">
            <section data-testid="settings-builder" className={`${PANEL} flex flex-wrap items-center gap-3 p-4 sm:px-5`}>
              <span className="grid h-10 w-10 flex-none place-items-center rounded-2xl bg-blue-600 text-white">
                <LayoutTemplate className="h-5 w-5" aria-hidden />
              </span>
              <div className="min-w-0 flex-1 basis-48">
                <p className={LABEL}>Template in use</p>
                <p className="text-sm font-semibold text-gray-900 dark:text-gray-50">Report card builder: {tvet ? "TVET (RTB / CAMIS)" : "Normal"}</p>
              </div>
              <span className="flex flex-none gap-1.5" aria-label={tvet ? "Marks are mapped into FA, CA and IA" : "Marks are mapped into CW, HW, MD and EOT"}>
                {(tvet ? ["FA", "CA", "IA"] : ["CW", "HW", "MD", "EOT"]).map((k) => (
                  <span key={k} className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-bold text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-300">
                    {k}
                  </span>
                ))}
              </span>
              <Link to="/report-cards/templates" className={GHOST_BTN} data-testid="manage-templates">
                Builders and templates <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
            </section>

            <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 xl:grid-cols-2">
              <div className="min-w-0 space-y-5">
                {tvet ? (
                  /* TVET: a module's mark is FA + CA + IA, each out of the module's own weight */
                  <Section
                    id="rc-weights"
                    icon={<Scale className="h-5 w-5" aria-hidden />}
                    title="Module mark"
                    tip="Each of the three assessments is marked out of the module's own weight, so a module with a larger weight counts for more in the term total. The Normal builder's class work shares are not used by this template."
                  >
                    {/* Three equal parts, so three equal tiles; the rule they share sits under them. */}
                    <div className="space-y-2.5" data-testid="tvet-formula">
                      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1 sm:gap-3">
                        {(
                          [
                            ["FA", "Formative"],
                            ["CA", "Comprehensive"],
                            ["IA", "Integrated"],
                          ] as const
                        ).map(([k, label], i) => (
                          <Fragment key={k}>
                            {i > 0 ? (
                              <span className="text-base font-bold leading-none text-gray-400 dark:text-gray-500" aria-hidden>
                                +
                              </span>
                            ) : null}
                            <span className="flex min-h-[4.5rem] min-w-0 flex-col items-center justify-center gap-0.5 rounded-2xl border border-blue-200 bg-blue-50 px-1 text-center sm:px-2 dark:border-blue-400/30 dark:bg-blue-500/10">
                              <span className="text-lg font-bold leading-6 text-blue-700 dark:text-blue-300">{k}</span>
                              <span className="max-w-full truncate text-[10px] font-medium leading-4 sm:text-[11px] text-gray-600 dark:text-gray-300" title={`${label} assessment`}>
                                {label}
                              </span>
                            </span>
                          </Fragment>
                        ))}
                      </div>
                      <p className="flex min-h-10 items-center justify-center gap-2 rounded-full bg-blue-600 px-3 py-2 text-center text-[13px] font-semibold leading-5 text-white sm:px-4 sm:text-sm">
                        <Scale className="h-4 w-4 flex-none" aria-hidden />
                        <span>
                          Each <span className="max-sm:hidden">is marked </span>out of the module's weight
                        </span>
                      </p>
                    </div>
                  </Section>
                ) : (
                  /* Normal: four kinds of work share a subject's 100 */
                  <Section
                    id="rc-weights"
                    icon={<Scale className="h-5 w-5" aria-hidden />}
                    title="Subject mark"
                    tip="A share is that kind of work's part of a subject's total. With End of term at 50, the end-of-term exam gives half of the subject's mark and the other three kinds share the rest. The four must add up to 100."
                    aside={
                      <p
                        data-testid="weight-total"
                        className={`rounded-full border px-3 py-1.5 text-sm font-bold tabular-nums ${
                          weightsOk
                            ? "border-emerald-200 text-emerald-700 dark:border-emerald-500/30 dark:text-emerald-300"
                            : "border-red-200 bg-red-50 text-red-700 dark:border-red-400/30 dark:bg-red-500/10 dark:text-red-300"
                        }`}
                      >
                        Total: {weightSum} / 100
                      </p>
                    }
                  >
                    <WeightBar items={CATEGORIES.map((c) => ({ key: c.key, value: num(form.weights[c.key]) }))} />
                    <div className="space-y-3">
                      {CATEGORIES.map((c, i) => (
                        <SliderField
                          key={c.key}
                          id={`rc-weight-${c.key}`}
                          label={`${c.label} (${c.key})`}
                          ariaLabel={`${c.key} weight`}
                          tip={c.tip}
                          swatch={SHARE_TONE[i]}
                          value={form.weights[c.key]}
                          onChange={(v) => patch({ weights: { ...form.weights, [c.key]: v } })}
                        />
                      ))}
                    </div>
                  </Section>
                )}

                {/* Each subject's own weight */}
                <Section
                  id="rc-module-weights"
                  icon={<Gauge className="h-5 w-5" aria-hidden />}
                  title={tvet ? "Module weights" : "Subject weights"}
                  tip={
                    tvet
                      ? "Every module has its own weight, kept on the subject in Amashuri. The marks of a module are out of its weight, so the term total and the average count a heavier module for more. Changing a weight here changes it on the subject."
                      : "A subject's weight in the overall average. Every subject counts once (weight 1) unless you give it another weight: with weight 2 a subject counts twice."
                  }
                >
                  {opened.has("marks") ? <SubjectWeightsList /> : null}
                  {tvet && form.default_module_weight != null ? (
                    <div className="mt-4 border-t border-gray-100 pt-4 dark:border-panel-line">
                      <SliderField
                        id="rc-default-module-weight"
                        label="No weight set"
                        ariaLabel="Default module weight"
                        tip="Used only for a module that has no weight of its own in Amashuri."
                        min={10}
                        max={200}
                        step={10}
                        value={form.default_module_weight}
                        onChange={(v) => patch({ default_module_weight: v })}
                      />
                    </div>
                  ) : null}
                </Section>
              </div>

              <div className="min-w-0 space-y-5">
                <Section
                  id="rc-pass"
                  icon={<Target className="h-5 w-5" aria-hidden />}
                  title="Pass mark"
                  tip="The lowest subject total that counts as a pass. The line on the scale shows which letters fall below it."
                  aside={
                    <span className="rounded-full bg-blue-600 px-4 py-1 text-lg font-bold tabular-nums text-white" data-testid="pass-mark-value">
                      {Number.isFinite(num(form.pass_mark)) ? num(form.pass_mark) : "–"}
                    </span>
                  }
                >
                  <ScaleBar bands={bands.map((b) => ({ min: num(b.min), letter: b.letter.trim() }))} passMark={num(form.pass_mark)} />
                  <SliderField id="rc-pass-mark" label="Pass mark (%)" ariaLabel="Pass mark" value={form.pass_mark} onChange={(v) => patch({ pass_mark: v })} />
                </Section>

                {/* Competence (RTB): only the TVET template uses it */}
                <div hidden={!tvet}>
                  <Section
                    id="rc-competence"
                    icon={<BadgeCheck className="h-5 w-5" aria-hidden />}
                    title="Competent from"
                    tip="A module is Competent when its mark (out of 100) reaches the mark set for its category, otherwise Not Yet Competent (NYC). RTB: 70% for specific modules; general and complementary modules commonly pass at 50%. A module's category comes from its subject group (named Specific, General or Complementary) or its code: CCM… complementary, GEN… general, other trade codes specific."
                  >
                    <div className="space-y-3">
                      {(
                        [
                          ["specific", "Specific modules", "The modules of the trade itself. RTB asks for 70% to be competent."],
                          ["general", "General modules", "Modules shared by every trade, such as languages and mathematics (codes starting with GEN)."],
                          ["complementary", "Complementary modules", "Supporting modules (codes starting with CCM)."],
                        ] as const
                      ).map(([k, label, tip]) => (
                        <SliderField
                          key={k}
                          id={`rc-threshold-${k}`}
                          label={`${label} (%)`}
                          ariaLabel={`Competence mark for ${label}`}
                          tip={tip}
                          value={form.thresholds[k]}
                          onChange={(v) => patch({ thresholds: { ...form.thresholds, [k]: v } })}
                        />
                      ))}
                    </div>
                  </Section>
                </div>
              </div>
            </div>

            {/* Grading scale */}
            <Section
              id="rc-bands"
              icon={<Award className="h-5 w-5" aria-hidden />}
              title="Grading scale"
              hint="A score gets the letter of the highest band whose minimum it reaches. One band must start at 0."
              tip="Each row is one grade: the lowest percent that earns it, its letter and the remark printed beside it. With bands at 90 (A) and 75 (B), a score of 82 gets B."
              aside={
                <button type="button" onClick={() => setBands(toBandRows(NGA_BANDS))} className={GHOST_BTN} data-testid="nga-preset">
                  Use NGA scale (A*–U)
                </button>
              }
              footer={<SaveBar saving={savingBands} disabled={bandErrors.length > 0} dirty={bandsDirty} onSave={() => void saveBands()} label="Save grading scale" testId="save-bands" />}
            >
              <div className={`grid ${BAND_GRID} gap-2 pb-1.5 ${LABEL}`} aria-hidden>
                <span className="pl-1">From %</span>
                <span className="pl-1">Letter</span>
                <span className="pl-1">Remark</span>
                <span />
              </div>
              <ul className="space-y-2" data-testid="band-rows">
                {bands.map((b, i) => (
                  <li key={b.key} className={`grid ${BAND_GRID} items-center gap-2`}>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      inputMode="decimal"
                      value={b.min}
                      onChange={(e) => setBand(b.key, { min: e.target.value })}
                      aria-label={`Band ${i + 1} minimum percent`}
                      className={`${INPUT} w-full tabular-nums`}
                    />
                    <input
                      value={b.letter}
                      maxLength={8}
                      onChange={(e) => setBand(b.key, { letter: e.target.value })}
                      aria-label={`Band ${i + 1} letter`}
                      className={`${INPUT} w-full text-center font-semibold`}
                    />
                    <input
                      value={b.remark}
                      onChange={(e) => setBand(b.key, { remark: e.target.value })}
                      aria-label={`Band ${i + 1} remark`}
                      placeholder="Remark"
                      className={`${INPUT} w-full min-w-0`}
                    />
                    <button
                      type="button"
                      onClick={() => setBands((rows) => rows.filter((r) => r.key !== b.key))}
                      disabled={bands.length <= 1}
                      aria-label={`Remove band ${i + 1}`}
                      className={ICON_BTN}
                    >
                      <Trash2 className="h-4 w-4" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={() => setBands((rows) => [...rows, { key: key(), min: "", letter: "", remark: "" }])}
                disabled={bands.length >= 20}
                className={`${GHOST_BTN} mt-3`}
              >
                <Plus className="h-4 w-4" aria-hidden /> Add band
              </button>
              {bandErrors.length ? (
                <div className="mt-3">
                  <Errors items={bandErrors} testId="band-errors" />
                </div>
              ) : null}
            </Section>
          </div>

          {/* ── Card content: what every card shows, with a live sample ── */}
          <div hidden={tab !== "card"} className="space-y-5" data-testid="tab-panel-card">
            <CardLogoCard />
            <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
              <div className="min-w-0 space-y-5">
                <Section id="rc-display" icon={<SlidersHorizontal className="h-5 w-5" aria-hidden />} title="Card display and approval" hint="What every card shows, and who may approve it.">
                  <div className="grid gap-3 md:grid-cols-2">
                    <Toggle
                      icon={<BarChart3 className="h-4 w-4" />}
                      label="Show class average"
                      hint="Each subject's class average beside the student's total."
                      tip="The average of the subject's totals over the students who are counted in the class. Which students count is set under Marks."
                      checked={form.show_class_average}
                      onChange={(v) => patch({ show_class_average: v })}
                    />
                    <Toggle icon={<GraduationCap className="h-4 w-4" />} label="Show subject teacher" hint="The teacher's name on each subject row." checked={form.show_subject_teacher} onChange={(v) => patch({ show_subject_teacher: v })} />
                    <Toggle
                      icon={<Trophy className="h-4 w-4" />}
                      label="Show position in class"
                      hint='E.g. "5th of 32".'
                      tip={`The student's rank by overall average among the classmates who are counted. With "Count only students with all marks" on, a student with a mark missing gets no position and is not in the "of 32".`}
                      checked={form.show_position}
                      onChange={(v) => patch({ show_position: v })}
                    />
                    <Toggle
                      icon={<ListOrdered className="h-4 w-4" />}
                      label="Show each module's position in class"
                      hint='E.g. "3/18" beside the module mark.'
                      tip="The student's rank in that one module among the classmates who are counted."
                      checked={form.show_subject_rank}
                      onChange={(v) => patch({ show_subject_rank: v })}
                    />
                    {/* The competence decision is the TVET template's: kept as it is under Normal, where the card has no place for it */}
                    <div hidden={!tvet}>
                      <Toggle
                        icon={<BadgeCheck className="h-4 w-4" />}
                        label="Show Competent / NYC decision"
                        hint="The RTB competence decision for each module."
                        tip="Prints Competent or Not Yet Competent beside each module, using the marks set under Marks. Off: the card shows marks only."
                        checked={form.show_competence}
                        onChange={(v) => patch({ show_competence: v })}
                      />
                    </div>
                    <Toggle
                      icon={<UserCheck className="h-4 w-4" />}
                      label="Approver must differ from reviewer"
                      hint="Four-eyes: whoever marked a card reviewed can't approve it too."
                      tip="On: two different people must check every card, one to review it and another to approve it. Off: one person may do both steps."
                      checked={form.require_distinct_approver}
                      onChange={(v) => patch({ require_distinct_approver: v })}
                    />
                  </div>
                  <label className="mt-5 flex max-w-sm flex-col gap-1.5">
                    <span className={LABEL}>Head of school title</span>
                    <input value={form.head_title} onChange={(e) => patch({ head_title: e.target.value })} placeholder="Principal" aria-label="Head of school title" className={`${INPUT} w-full`} />
                  </label>
                </Section>

                <Section
                  id="rc-attributes"
                  icon={<Heart className="h-5 w-5" aria-hidden />}
                  title="Behaviour attributes"
                  tip="The list of behaviours on every card. The class teacher gives each one a rating per student. Use the arrows to change the order they are printed in."
                  hint="What class teachers rate on every card (Excellent / Very good / Good), in this order. 1 to 16."
                >
                  <ol className="space-y-2" data-testid="attribute-rows">
                    {form.attributes.map((a, i) => (
                      <li key={a.key} className="flex items-center gap-1 sm:gap-2">
                        <span className="w-5 flex-none text-right text-xs tabular-nums text-gray-500 dark:text-gray-500">{i + 1}.</span>
                        <input
                          value={a.name}
                          onChange={(e) => patch({ attributes: form.attributes.map((x) => (x.key === a.key ? { ...x, name: e.target.value } : x)) })}
                          aria-label={`Attribute ${i + 1}`}
                          className={`${INPUT} min-w-0 flex-1`}
                        />
                        <div className="flex flex-none">
                          <button type="button" onClick={() => moveAttribute(i, -1)} disabled={i === 0} aria-label={`Move ${a.name || "attribute"} up`} className={`${ICON_BTN} max-sm:w-8`}>
                            <ArrowUp className="h-4 w-4" aria-hidden />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveAttribute(i, 1)}
                            disabled={i === form.attributes.length - 1}
                            aria-label={`Move ${a.name || "attribute"} down`}
                            className={`${ICON_BTN} max-sm:w-8`}
                          >
                            <ArrowDown className="h-4 w-4" aria-hidden />
                          </button>
                          <button
                            type="button"
                            onClick={() => patch({ attributes: form.attributes.filter((x) => x.key !== a.key) })}
                            disabled={form.attributes.length <= 1}
                            aria-label={`Remove ${a.name || "attribute"}`}
                            className={`${ICON_BTN} max-sm:w-8`}
                          >
                            <Trash2 className="h-4 w-4" aria-hidden />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ol>
                  <button
                    type="button"
                    onClick={() => patch({ attributes: [...form.attributes, { key: key(), name: "" }] })}
                    disabled={form.attributes.length >= 16}
                    className={`${GHOST_BTN} mt-3`}
                  >
                    <Plus className="h-4 w-4" aria-hidden /> Add attribute
                  </button>
                </Section>

                <Section
                  id="rc-groups"
                  icon={<BookOpen className="h-5 w-5" aria-hidden />}
                  title="Subject groups"
                  tip="Groups only arrange the card: each group is a heading with its subjects under it. One exception: a group named Specific, General or Complementary also gives its modules that competence mark."
                  hint='Headings on the card, e.g. "Core modules" and "Specific modules". A subject sits in one group at most; ungrouped subjects are listed after them.'
                >
                  {subjectsState === "loading" && (
                    <div className="mb-3 space-y-2" data-testid="subjects-loading">
                      <Skeleton className="h-3 w-48" />
                    </div>
                  )}
                  {subjectsState === "failed" && (
                    <p className="mb-3 flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-300">
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 flex-none" aria-hidden /> Couldn't load the subject list. Type subject ids instead, separated by commas.
                    </p>
                  )}
                  {form.groups.length === 0 && <p className="text-sm text-gray-600 dark:text-gray-400">No groups: subjects are listed in one block.</p>}
                  <ul className="grid gap-3 2xl:grid-cols-2">
                    {form.groups.map((g, i) => {
                      const options = (subjects ?? []).filter((s) => !assigned.has(s.id));
                      return (
                        <li key={g.key} className="min-w-0 rounded-2xl border border-gray-200 p-3 dark:border-white/10" data-testid={`group-${i}`}>
                          <div className="flex items-center gap-1">
                            <input
                              value={g.name}
                              onChange={(e) => setGroup(g.key, { name: e.target.value })}
                              placeholder="Group name"
                              aria-label={`Group ${i + 1} name`}
                              className={`${INPUT} min-w-0 flex-1 font-medium`}
                            />
                            <button
                              type="button"
                              onClick={() => patch({ groups: form.groups.filter((x) => x.key !== g.key) })}
                              aria-label={`Remove group ${g.name || i + 1}`}
                              className={ICON_BTN}
                            >
                              <Trash2 className="h-4 w-4" aria-hidden />
                            </button>
                          </div>
                          {subjectsState === "failed" ? (
                            <input
                              value={manualIds[g.key] ?? ""}
                              onChange={(e) => {
                                const text = e.target.value;
                                setManualIds((m) => ({ ...m, [g.key]: text }));
                                const others = new Set(form.groups.filter((x) => x.key !== g.key).flatMap((x) => x.subject_ids));
                                const ids = [...new Set(text.split(/[\s,]+/).map(Number).filter((n) => Number.isInteger(n) && n > 0 && !others.has(n)))];
                                setGroup(g.key, { subject_ids: ids });
                              }}
                              placeholder="Subject ids, e.g. 12, 15, 31"
                              aria-label={`Group ${i + 1} subject ids`}
                              className={`${INPUT} mt-2 w-full`}
                            />
                          ) : (
                            <>
                              <div className="mt-3 flex flex-wrap gap-1.5">
                                {g.subject_ids.length === 0 && <span className={HINT}>No subjects yet.</span>}
                                {g.subject_ids.map((id) => (
                                  <span
                                    key={id}
                                    className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-full bg-blue-50 py-1 pl-3 pr-1 text-xs font-medium text-blue-800 dark:bg-blue-500/10 dark:text-blue-200"
                                  >
                                    <span className="truncate">{subjectName.get(id) ?? `Subject #${id}`}</span>
                                    <button
                                      type="button"
                                      onClick={() => setGroup(g.key, { subject_ids: g.subject_ids.filter((x) => x !== id) })}
                                      aria-label={`Remove ${subjectName.get(id) ?? `subject ${id}`} from ${g.name || "the group"}`}
                                      className="grid h-6 w-6 flex-none place-items-center rounded-full hover:bg-blue-100 dark:hover:bg-blue-500/20"
                                    >
                                      <X className="h-3 w-3" aria-hidden />
                                    </button>
                                  </span>
                                ))}
                              </div>
                              {subjectsState === "ready" && (
                                <div className="mt-3">
                                  <Select
                                    size="sm"
                                    variant="outline"
                                    value=""
                                    onValueChange={(v) => {
                                      const id = Number(v);
                                      if (id) setGroup(g.key, { subject_ids: [...g.subject_ids, id] });
                                    }}
                                    disabled={options.length === 0}
                                    aria-label={`Add a subject to group ${i + 1}`}
                                  >
                                    <option value="">{options.length ? "Add subject…" : "Every subject is grouped"}</option>
                                    {options.map((s) => (
                                      <option key={s.id} value={String(s.id)}>
                                        {s.name}
                                      </option>
                                    ))}
                                  </Select>
                                </div>
                              )}
                            </>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                  <button
                    type="button"
                    onClick={() => patch({ groups: [...form.groups, { key: key(), name: "", subject_ids: [] }] })}
                    disabled={form.groups.length >= 10}
                    className={`${GHOST_BTN} mt-3`}
                  >
                    <Plus className="h-4 w-4" aria-hidden /> Add group
                  </button>
                </Section>
              </div>

              <aside className="min-w-0 space-y-2 xl:sticky xl:top-20" aria-label="Live preview">
                <p className="flex items-center gap-2 text-xs font-bold text-blue-700 dark:text-blue-300">
                  <span className="h-2 w-2 rounded-full bg-blue-600 dark:bg-blue-400" aria-hidden /> Live preview
                </p>
                <CardPreviewMini
                  builder={builder}
                  passMark={num(form.pass_mark)}
                  thresholds={{ specific: num(form.thresholds.specific), general: num(form.thresholds.general) }}
                  bands={bands.map((b) => ({ min: num(b.min), letter: b.letter.trim() }))}
                  showPosition={form.show_position}
                  showClassAverage={form.show_class_average}
                  showTeacher={form.show_subject_teacher}
                  showSubjectRank={form.show_subject_rank}
                  showCompetence={form.show_competence}
                  attributes={form.attributes.map((a) => a.name.trim())}
                  headTitle={form.head_title.trim()}
                  twoSigners={form.require_distinct_approver}
                />
              </aside>
            </div>
          </div>

          {/* Marks and card content are saved together; in reach while there is something to save */}
          <div
            hidden={tab !== "marks" && tab !== "card" && !schemeDirty}
            className={`space-y-3 rounded-3xl border bg-white p-3 dark:bg-panel-raised sm:px-5 ${schemeDirty ? "sticky bottom-3 z-sticky border-blue-400 dark:border-blue-500/60" : "border-gray-200 dark:border-panel-line"}`}
          >
            <div className="max-h-32 overflow-y-auto empty:hidden">
              <Errors items={schemeErrors} testId="scheme-errors" />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
              <Link to="/report-cards" className="text-sm font-medium text-blue-700 hover:underline dark:text-blue-300 max-sm:hidden">
                Back to report cards
              </Link>
              <div className="max-sm:w-full">
                <SaveBar
                  saving={savingScheme}
                  disabled={schemeErrors.length > 0}
                  dirty={schemeDirty}
                  onSave={() => void saveScheme()}
                  label="Save report card settings"
                  testId="save-scheme"
                />
              </div>
            </div>
          </div>

          {/* Who counts, release, holds and history: each switch saves on its own */}
          <ReleaseControls onHolds={setHolds} view={releaseView} />
        </>
      )}
    </div>
  );
}
