import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AlertCircle, Check, CheckCircle2, Eye, LayoutTemplate, Loader2, PenLine, RotateCcw, Save, Settings2, Sparkles } from "lucide-react";
import { toast } from "react-toastify";
import { PageHeader } from "../components/ui/PageHeader";
import { Skeleton } from "../components/ui/Skeleton";
import ConfirmDialog from "../components/ui/ConfirmDialog";
import TemplateCanvas from "../components/ReportCard/templates/TemplateCanvas";
import TemplatePreviewModal from "../components/ReportCard/templates/TemplatePreviewModal";
import { sampleNormalDocument, sampleTvetDocument } from "../components/ReportCard/templates/sampleDocuments";
import SchoolProfileCard from "../components/ReportCard/templates/SchoolProfileCard";
import ModuleWeightsEditor from "../components/ReportCard/templates/ModuleWeightsEditor";
import SampleWeightsSection from "../components/ReportCard/templates/SampleWeightsSection";
import FormativeDefaultPanel from "../components/ReportCard/templates/FormativeDefaultPanel";
import SchoolComponentWeightsPanel from "../components/ReportCard/templates/SchoolComponentWeightsPanel";
import { describeKinds } from "../components/ReportCard/templates/formativeText";
import { NORMAL_STRUCTURE, TVET_STRUCTURE, refreshReportCardStructure } from "../hooks/useReportCardStructure";
import { useStudioStatus } from "../features/reportCardStudio/hooks/useStudioStatus";
import type { ReportCardBuilderKind, ReportCardDocument } from "../services/reportCardApi";
import {
  DEFAULT_TVET_OPTIONS,
  ReportCardWorkflowApi,
  apiMessage,
  type ReportCardScheme,
  type SchoolProfileField,
  type TvetTemplateOptions,
} from "../services/reportCardWorkflowApi";

/**
 * Report card builders and templates (REPORT_CARDS_APPROVE): the school picks
 * the builder its teachers map marks into, Normal (CW/HW/MD/EOT) or TVET
 * (FA/CA/IA, RTB / CAMIS), each with its own card template. The page shows
 * both templates live with sample data, switches the builder with a
 * confirmation, and edits the TVET template's options: the school block the
 * CAMIS header prints, the qualification, and each module's weight (MIS
 * learning hours, overridable). The Normal template's options live on the
 * settings page.
 */

type Opts = TvetTemplateOptions;

// Report Card Studio entry (manager when studio.enabled is on); a lazy chunk so the old page stays light.
// The flag is checked here: with the Studio off the old page renders at once and no Studio code loads.
const StudioEntry = lazy(() => import("../features/reportCardStudio/shell/StudioEntry"));

const GHOST =
  "inline-flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm font-semibold text-text-primary-light transition-colors hover:border-blue-300 hover:text-blue-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-40 dark:border-panel-line dark:bg-panel-raised dark:text-text-primary-dark dark:hover:text-blue-300";
const PRIMARY =
  "inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40";
const CARD = "min-w-0 rounded-3xl border border-gray-200 bg-white p-4 dark:border-panel-line dark:bg-panel-dark md:p-5";

/** Problems with the TVET options; empty when the server will accept them (mirrors normalizeTvetOptions). */
// eslint-disable-next-line react-refresh/only-export-components
export function validateTvetOptions(o: Opts, weights: Record<string, string>): string[] {
  const errors: string[] = [];
  const max: Array<[keyof Opts, number, string]> = [
    ["district", 60, "The district"],
    ["sector", 80, "The sector"],
    ["school_email", 120, "The school email"],
    ["school_phone", 40, "The school phone"],
    ["headmaster_name", 80, "The headmaster's name"],
    ["qualification_title", 120, "The qualification title"],
  ];
  for (const [k, n, label] of max) if (String(o[k] ?? "").trim().length > n) errors.push(`${label} is at most ${n} characters.`);
  if (!Number.isFinite(o.default_module_weight) || o.default_module_weight <= 0 || o.default_module_weight > 1000) errors.push("The default module weight must be between 1 and 1000.");
  const bad = Object.values(weights).filter((v) => v.trim() !== "" && (!Number.isFinite(Number(v)) || Number(v) <= 0 || Number(v) > 1000));
  if (bad.length) errors.push(`${bad.length} module weight${bad.length === 1 ? " is" : "s are"} not between 1 and 1000.`);
  return errors;
}

/** The sample card dressed with the school's details (MIS, as being edited) and the template's options: the live preview. */
function decorateTvet(doc: ReportCardDocument, o: Opts, school: Partial<Record<SchoolProfileField, string>> = {}): ReportCardDocument {
  if (!doc.tvet) return doc;
  const v = (mis: string | undefined, own: string) => (mis?.trim() ? mis.trim() : own.trim());
  return {
    ...doc,
    school: school.name?.trim() ? { ...doc.school, name: school.name.trim() } : doc.school,
    qualification: {
      ...(doc.qualification ?? { rqf_level: null, trade: null, title: null, sector: null }),
      title: o.qualification_title.trim() || doc.qualification?.title || school.qualification_title?.trim() || null,
      trade: school.trade?.trim() || doc.qualification?.trade || null,
      sector: v(school.sector, o.sector) || null,
    },
    tvet: {
      ...doc.tvet,
      school: {
        district: v(school.district, o.district),
        email: v(school.contact_email, o.school_email),
        phone: v(school.contact_phone, o.school_phone),
        headmaster: v(school.head_teacher_name, o.headmaster_name),
      },
      show_attendance: o.show_attendance,
      show_attributes: o.show_attributes,
    },
  };
}

function Toggle({ label, hint, checked, onChange, testId }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; testId?: string }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2">
      <div className="min-w-0">
        <p className="text-sm font-medium text-text-primary-light dark:text-text-primary-dark">{label}</p>
        {hint && <p className="text-xs text-text-secondary-light dark:text-text-secondary-dark">{hint}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        data-testid={testId}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400/40 ${
          checked ? "border-blue-600 bg-blue-600" : "border-gray-300 bg-gray-200 dark:border-white/15 dark:bg-white/10"
        }`}
      >
        <span className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${checked ? "translate-x-6" : "translate-x-1"}`} />
      </button>
    </div>
  );
}


function PageSkeleton() {
  return (
    <div className="space-y-6" data-testid="templates-skeleton">
      <div className="grid gap-4 md:grid-cols-2">
        {[0, 1].map((i) => (
          <div key={i} className={CARD}>
            <Skeleton className="h-56 w-full rounded-2xl" />
            <Skeleton className="mt-4 h-5 w-40" />
            <Skeleton className="mt-2 h-3 w-full" />
            <Skeleton className="mt-4 h-9 w-36" />
          </div>
        ))}
      </div>
      <div className={CARD}>
        <Skeleton className="h-5 w-48" />
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      </div>
    </div>
  );
}

function LegacyTemplatesPage() {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [scheme, setScheme] = useState<ReportCardScheme | null>(null);
  const [builder, setBuilder] = useState<ReportCardBuilderKind>("normal");
  const [opts, setOpts] = useState<Opts>(DEFAULT_TVET_OPTIONS);
  const [weights, setWeights] = useState<Record<string, string>>({});
  const saved = useRef("");
  const [savingOpts, setSavingOpts] = useState(false);
  const [switchTo, setSwitchTo] = useState<ReportCardBuilderKind | null>(null);
  const [switching, setSwitching] = useState(false);
  const [preview, setPreview] = useState<ReportCardBuilderKind | null>(null);
  const [formativeKey, setFormativeKey] = useState(0);
  const [previewEdit, setPreviewEdit] = useState(false);
  const [schoolKey, setSchoolKey] = useState(0);

  const [schoolDraft, setSchoolDraft] = useState<Partial<Record<SchoolProfileField, string>>>({});

  const snapshot = (o: Opts, w: Record<string, string>) =>
    JSON.stringify({ ...o, module_weights: Object.fromEntries(Object.entries(w).filter(([, v]) => v.trim() !== "").sort()) });

  useEffect(() => {
    let live = true;
    setLoading(true);
    setLoadError(null);
    ReportCardWorkflowApi.scheme()
      .then((res) => {
        if (!live) return;
        const s = res.data.scheme;
        const o = { ...DEFAULT_TVET_OPTIONS, ...(s.tvet ?? {}) };
        const w = Object.fromEntries(Object.entries(o.module_weights ?? {}).map(([k, v]) => [k, String(v)]));
        setScheme(s);
        setBuilder(s.builder === "tvet" ? "tvet" : "normal");
        setOpts(o);
        setWeights(w);
        saved.current = snapshot(o, w);
      })
      .catch((e) => {
        if (!live) return;
        const msg = apiMessage(e, "Couldn't load the report card templates.");
        setLoadError(msg);
        toast.error(msg);
      })
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [reload]);


  const errors = useMemo(() => validateTvetOptions(opts, weights), [opts, weights]);
  const dirty = snapshot(opts, weights) !== saved.current;
  const patch = (p: Partial<Opts>) => setOpts((o) => ({ ...o, ...p }));

  const samples = useMemo(
    () => ({
      normal: sampleNormalDocument(),
      tvet: decorateTvet(sampleTvetDocument(true), opts, schoolDraft),
    }),
    [opts, schoolDraft],
  );
  const decorate = useCallback((d: ReportCardDocument) => decorateTvet(d, opts, schoolDraft), [opts, schoolDraft]);

  const confirmSwitch = async () => {
    const to = switchTo;
    setSwitchTo(null);
    if (!to) return;
    setSwitching(true);
    try {
      const res = await ReportCardWorkflowApi.saveScheme({ builder: to });
      setBuilder(res.data.scheme.builder === "tvet" ? "tvet" : "normal");
      setScheme(res.data.scheme);
      await refreshReportCardStructure(to === "tvet" ? TVET_STRUCTURE : undefined);
      toast.success(`The school now uses the ${to === "tvet" ? "TVET" : "Normal"} builder. Teachers map marks into ${to === "tvet" ? "FA, CA and IA" : "CW, HW, MD and EOT"}.`);
      if (to === "tvet") {
        // FA by default: this term's unmapped work goes to FA straight away.
        try {
          const r = await ReportCardWorkflowApi.mapFormative(false);
          if (r.data.mapped) toast.success(`Mapped ${describeKinds(r.data.by_kind)} to FA.`);
        } catch (e) {
          toast.error(apiMessage(e, "Couldn't map this term's work to FA; use “Map to FA” below."));
        }
        setFormativeKey((k) => k + 1);
      }
    } catch (e) {
      toast.error(apiMessage(e, "Couldn't switch the report card builder."));
    } finally {
      setSwitching(false);
    }
  };

  const saveOpts = async () => {
    if (errors.length) {
      toast.error(errors[0]);
      return;
    }
    setSavingOpts(true);
    try {
      const module_weights = Object.fromEntries(Object.entries(weights).filter(([, v]) => v.trim() !== "").map(([k, v]) => [k, Number(v)]));
      const res = await ReportCardWorkflowApi.saveScheme({ tvet: { ...opts, module_weights } });
      const o = { ...DEFAULT_TVET_OPTIONS, ...(res.data.scheme.tvet ?? {}) };
      const w = Object.fromEntries(Object.entries(o.module_weights ?? {}).map(([k, v]) => [k, String(v)]));
      setOpts(o);
      setWeights(w);
      saved.current = snapshot(o, w);
      toast.success("TVET template saved.");
    } catch (e) {
      toast.error(apiMessage(e, "Couldn't save the TVET template."));
    } finally {
      setSavingOpts(false);
    }
  };


  const templates: Array<{ key: ReportCardBuilderKind; doc: ReportCardDocument; structure: typeof NORMAL_STRUCTURE; points: string[] }> = [
    {
      key: "normal",
      doc: samples.normal,
      structure: { ...NORMAL_STRUCTURE, categories: NORMAL_STRUCTURE.categories.map((c) => ({ ...c, weight: scheme?.category_weights?.[c.key as "CW"] ?? c.weight })) },
      points: ["Weighted categories out of 100", "Letter grades, class average, position", "Attendance, attributes, comments"],
    },
    {
      key: "tvet",
      doc: samples.tvet,
      structure: TVET_STRUCTURE,
      points: ["FA · CA · IA out of each module's weight", "Termly cards; Term 3 carries the year (AT, %, decision)", "Competent / NYC by RTB pass lines, conduct /40"],
    },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-6">
      <PageHeader
        back={{ to: "/report-cards", label: "Back to report cards" }}
        breadcrumb={[{ label: "Report cards", to: "/report-cards" }, { label: "Builders and templates" }]}
        icon={<LayoutTemplate className="h-6 w-6 text-blue-600 dark:text-blue-400" aria-hidden />}
        title="Report card builders and templates"
        description="Choose how teachers map marks and how every card in the school looks. Cards already approved keep the format they were approved in."
        actions={
          <Link to="/report-cards/settings" className={GHOST}>
            <Settings2 className="h-4 w-4" aria-hidden /> Card settings
          </Link>
        }
      />

      {loading ? (
        <PageSkeleton />
      ) : loadError || !scheme ? (
        <div className={`${CARD} flex flex-col items-center gap-3 p-8 text-center`}>
          <AlertCircle className="h-8 w-8 text-blue-600" aria-hidden />
          <p className="text-sm text-text-primary-light dark:text-text-primary-dark">{loadError ?? "Couldn't load the templates."}</p>
          <button type="button" onClick={() => setReload((r) => r + 1)} className={GHOST}>
            <RotateCcw className="h-4 w-4" aria-hidden /> Try again
          </button>
        </div>
      ) : (
        <>
          {/* 1. The builder: two templates side by side */}
          <section aria-labelledby="tpl-builders">
            <h2 id="tpl-builders" className="mb-3 text-base font-semibold text-text-primary-light dark:text-text-primary-dark">
              Builder
            </h2>
            <div role="radiogroup" aria-label="Report card builder" className="grid gap-4 md:grid-cols-2">
              {templates.map((t) => {
                const active = builder === t.key;
                return (
                  <article
                    key={t.key}
                    role="radio"
                    aria-checked={active}
                    data-testid={`template-${t.key}`}
                    className={`flex min-w-0 flex-col rounded-3xl border bg-white p-3 transition-colors dark:bg-panel-dark ${
                      active ? "border-blue-600 ring-2 ring-blue-500/20 dark:border-blue-500" : "border-gray-200 hover:border-blue-300 dark:border-panel-line dark:hover:border-blue-500/40"
                    }`}
                  >
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => setPreview(t.key)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setPreview(t.key);
                        }
                      }}
                      aria-label={`Preview the ${t.structure.label} template`}
                      className="group relative block h-64 cursor-pointer overflow-hidden rounded-2xl border border-gray-100 bg-gray-50 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-panel-line dark:bg-panel-raised"
                    >
                      <div className="px-3 pt-3">
                        <div className="overflow-hidden rounded-xl bg-white">
                          <TemplateCanvas doc={t.doc} />
                        </div>
                      </div>
                      <span className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-gray-50 to-transparent dark:from-panel-raised" aria-hidden="true" />
                      <span className="absolute bottom-3 left-1/2 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-blue-700 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 dark:bg-panel-dark dark:text-blue-300">
                        <Eye className="h-3.5 w-3.5" aria-hidden /> Open preview
                      </span>
                    </div>
                    <div className="flex flex-1 flex-col px-1 pb-1 pt-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-semibold text-text-primary-light dark:text-text-primary-dark">{t.structure.label}</h3>
                        {active && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-blue-600 px-2 py-0.5 text-[11px] font-semibold text-white" data-testid={`in-use-${t.key}`}>
                            <Check className="h-3 w-3" aria-hidden /> In use
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-text-secondary-light dark:text-text-secondary-dark">{t.structure.description}</p>
                      <div className="mt-3 flex flex-wrap gap-1.5" aria-label="Mapping categories">
                        {t.structure.categories.map((c) => (
                          <span
                            key={c.key}
                            title={c.hint}
                            className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-300"
                          >
                            {c.short} {t.key === "tvet" ? "/ weight" : `${c.weight}%`}
                          </span>
                        ))}
                      </div>
                      <ul className="mt-3 space-y-1 text-xs text-text-secondary-light dark:text-text-secondary-dark">
                        {t.points.map((p) => (
                          <li key={p} className="flex items-start gap-1.5">
                            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-blue-600 dark:text-blue-400" aria-hidden /> {p}
                          </li>
                        ))}
                      </ul>
                      <div className="mt-auto flex flex-wrap items-center gap-2 pt-4">
                        <button type="button" onClick={() => setPreview(t.key)} className={GHOST} data-testid={`preview-${t.key}`}>
                          <Eye className="h-4 w-4" aria-hidden /> Preview
                        </button>
                        {t.key === "tvet" && (
                          <button
                            type="button"
                            onClick={() => {
                              setPreviewEdit(true);
                              setPreview("tvet");
                            }}
                            className={GHOST}
                            data-testid="edit-visually"
                          >
                            <PenLine className="h-4 w-4" aria-hidden /> Edit on the card
                          </button>
                        )}
                        {active ? (
                          <span className="text-xs text-text-secondary-light dark:text-text-secondary-dark">Teachers map marks into {t.structure.categories.map((c) => c.short).join(", ")}.</span>
                        ) : (
                          <button type="button" onClick={() => setSwitchTo(t.key)} disabled={switching} className={PRIMARY} data-testid={`use-${t.key}`}>
                            {switching ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Sparkles className="h-4 w-4" aria-hidden />}
                            Use this builder
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>

          {builder === "tvet" && <FormativeDefaultPanel refreshKey={formativeKey} />}

          {/* Kinds of work inside each category, before they merge (school default) */}
          <SchoolComponentWeightsPanel key={builder} structure={builder === "tvet" ? TVET_STRUCTURE : NORMAL_STRUCTURE} />

          {/* 2. The school's details, kept in MIS (per tenant) */}
          <SchoolProfileCard template={opts} onDraft={setSchoolDraft} refreshKey={schoolKey} />

          {/* The sample card of the builder in use, with each subject's weight editable on it */}
          <SampleWeightsSection builder={builder} decorate={decorate} />

          {/* 3. TVET template options + live preview */}
          <section aria-labelledby="tpl-tvet" className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
            <div className={CARD}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 id="tpl-tvet" className="text-base font-semibold text-text-primary-light dark:text-text-primary-dark">
                    TVET template
                  </h2>
                  <p className="mt-0.5 text-xs text-text-secondary-light dark:text-text-secondary-dark">
                    {builder === "tvet"
                      ? "What the CAMIS header and footer print, and each module's weight."
                      : "Kept ready for when the school switches to the TVET builder."}
                  </p>
                </div>
                {builder !== "tvet" && (
                  <span className="rounded-full bg-gray-100 px-2.5 py-1 text-[11px] font-semibold text-text-secondary-light dark:bg-white/10 dark:text-text-secondary-dark">Not in use</span>
                )}
              </div>

              <h3 className="mt-5 text-xs font-bold uppercase tracking-wide text-text-secondary-light dark:text-text-secondary-dark">School additions</h3>
              <div className="mt-1 divide-y divide-gray-100 dark:divide-panel-line">
                <Toggle label="Show attendance" hint="Not on the CAMIS card; a short line under the table." checked={opts.show_attendance} onChange={(v) => patch({ show_attendance: v })} testId="toggle-attendance" />
                <Toggle label="Show general attributes" hint="The class teacher's ratings, as one line." checked={opts.show_attributes} onChange={(v) => patch({ show_attributes: v })} testId="toggle-attributes" />
              </div>

              <div className="mt-5">
                <ModuleWeightsEditor
                  overrides={weights}
                  defaultWeight={opts.default_module_weight}
                  onDefaultWeight={(n) => patch({ default_module_weight: n })}
                  onRemoveOverride={(id) => setWeights((w) => ({ ...w, [String(id)]: "" }))}
                />
              </div>

              {errors.length > 0 && (
                <ul data-testid="tvet-errors" className="mt-4 space-y-1 rounded-2xl border border-blue-200 bg-blue-50 p-3 text-xs text-blue-800 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-200">
                  {errors.map((e) => (
                    <li key={e} className="flex items-start gap-1.5">
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" aria-hidden /> {e}
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-4 flex flex-wrap items-center justify-end gap-3 border-t border-gray-100 pt-4 dark:border-panel-line">
                {dirty ? (
                  <button
                    type="button"
                    className={GHOST}
                    onClick={() => {
                      const s = JSON.parse(saved.current) as Opts;
                      setOpts({ ...DEFAULT_TVET_OPTIONS, ...s });
                      setWeights(Object.fromEntries(Object.entries(s.module_weights ?? {}).map(([k, v]) => [k, String(v)])));
                    }}
                  >
                    Discard changes
                  </button>
                ) : (
                  !savingOpts && (
                    <span className="flex items-center gap-1 text-xs text-text-secondary-light dark:text-text-secondary-dark">
                      <CheckCircle2 className="h-3.5 w-3.5 text-blue-600" aria-hidden /> No unsaved changes
                    </span>
                  )
                )}
                <button type="button" onClick={() => void saveOpts()} disabled={savingOpts || !dirty || errors.length > 0} className={PRIMARY} data-testid="save-tvet">
                  {savingOpts ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Save className="h-4 w-4" aria-hidden />}
                  {savingOpts ? "Saving…" : "Save TVET template"}
                </button>
              </div>
            </div>

            {/* Live preview of the options being edited */}
            <aside className="lg:sticky lg:top-4 lg:self-start">
              <div className={CARD}>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-text-primary-light dark:text-text-primary-dark">Live preview</p>
                  <span className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setPreviewEdit(true);
                        setPreview("tvet");
                      }}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline dark:text-blue-300"
                    >
                      <PenLine className="h-3.5 w-3.5" aria-hidden /> Edit on the card
                    </button>
                    <button type="button" onClick={() => setPreview("tvet")} className="text-xs font-semibold text-blue-700 hover:underline dark:text-blue-300">
                      Full size
                    </button>
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-text-secondary-light dark:text-text-secondary-dark">Sample learner, your settings{dirty ? " (unsaved)" : ""}.</p>
                <div className="mt-3 overflow-hidden rounded-2xl border border-gray-100 bg-white dark:border-panel-line" data-testid="live-preview">
                  <TemplateCanvas doc={samples.tvet} />
                </div>
              </div>
            </aside>
          </section>

          {/* 3. Normal template options live on the settings page */}
          <section className={CARD} aria-labelledby="tpl-normal">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 id="tpl-normal" className="text-base font-semibold text-text-primary-light dark:text-text-primary-dark">
                  Normal template
                </h2>
                <p className="mt-0.5 text-xs text-text-secondary-light dark:text-text-secondary-dark">
                  Weights CW {scheme.category_weights.CW} · HW {scheme.category_weights.HW} · MD {scheme.category_weights.MD} · EOT {scheme.category_weights.EOT}, pass mark {scheme.pass_mark}%, position{" "}
                  {scheme.show_position ? "shown" : "hidden"}, class average {scheme.show_class_average ? "shown" : "hidden"}.
                </p>
              </div>
              <Link to="/report-cards/settings" className={GHOST}>
                <Settings2 className="h-4 w-4" aria-hidden /> Edit in settings
              </Link>
            </div>
          </section>
        </>
      )}

      <ConfirmDialog
        open={switchTo != null}
        title={`Use the ${switchTo === "tvet" ? "TVET" : "Normal"} builder?`}
        description={
          switchTo === "tvet"
            ? "Teachers will map marks into FA, CA and IA, each out of the module weight, and draft cards will use the TVET (CAMIS) template. This term's unmapped quizzes, assignments and recorded marks are mapped to FA, and new ones go to FA automatically. Existing CW/HW/MD mappings count as FA and EOT as CA; nothing is deleted. Approved and published cards keep the format they were approved in."
            : "Teachers will map marks into CW, HW, MD and EOT with the school's weights, and draft cards will use the Normal template. Existing FA mappings count as MD and CA as EOT; IA mappings won't count. Approved and published cards keep the format they were approved in."
        }
        confirmLabel="Switch builder"
        onConfirm={() => void confirmSwitch()}
        onCancel={() => setSwitchTo(null)}
      />
      {preview && (
        <TemplatePreviewModal
          builder={preview}
          open
          onClose={() => {
            setPreview(null);
            setPreviewEdit(false);
          }}
          decorate={preview === "tvet" ? decorate : undefined}
          editable
          startEditing={previewEdit}
          display={(() => {
            try {
              const s = JSON.parse(saved.current || "{}") as Partial<Opts>;
              return { attendance: !!s.show_attendance, attributes: !!s.show_attributes };
            } catch {
              return { attendance: opts.show_attendance, attributes: opts.show_attributes };
            }
          })()}
          onSaved={(what) => {
            if (what.school) setSchoolKey((k) => k + 1);
            if (what.display) setReload((r) => r + 1);
          }}
        />
      )}
    </div>
  );
}

/**
 * /report-cards/templates: the Report Card Studio's templates manager when
 * the school has the Studio turned on (app setting studio.enabled), else the
 * old builders and templates page. With the Studio on, the old page stays
 * reachable as "Old settings" (?view=old).
 */
export default function ReportCardTemplatesPage() {
  const [params] = useSearchParams();
  if (params.get("view") === "old")
    return (
      <>
        <Link to="/report-cards/templates" className={`${GHOST.replace("rounded-xl", "rounded-full")} mb-3`}>
          <LayoutTemplate className="h-4 w-4" aria-hidden="true" /> Report Card Studio
        </Link>
        <LegacyTemplatesPage />
      </>
    );
  return <TemplatesEntry />;
}

function TemplatesEntry() {
  const { status, loading } = useStudioStatus();
  if (!loading && !status?.enabled) return <LegacyTemplatesPage />;
  return (
    <Suspense fallback={null}>
      <StudioEntry legacy={<LegacyTemplatesPage />} status={status} loading={loading} />
    </Suspense>
  );
}
