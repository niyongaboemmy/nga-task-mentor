import { CheckCircle2, Clock3, ListChecks, Plus } from "lucide-react";
import type { CategoryCoverage, MarksCoverage } from "../../services/instructorOverviewApi";
import type { AssessmentType } from "../../services/manualAssessmentApi";

/** The manual assessment type a "record this category" shortcut starts with. */
export function typeForCategory(category: string): AssessmentType {
  if (category === "HW") return "homework";
  if (category === "MD") return "midterm";
  if (category === "EOT" || category === "CA") return "ca_end_of_term";
  return "class_work";
}

const STATUS_TEXT: Record<CategoryCoverage["status"], string> = {
  none: "No marks yet",
  waiting: "Not over yet",
  incomplete: "Missing marks",
  complete: "Complete",
};

/**
 * Per subject, each category of the school's report card (Normal: CW/HW/MD/EOT;
 * TVET: FA/CA): which have no assessment yet and which miss marks. A gap is
 * one click from being fixed: "Record" opens a new assessment of the right
 * type for that subject (the end-of-term exam for CA/EOT), "Complete" lists
 * the assessments with missing marks. IA is not reviewed (given once, in any term).
 */
export default function MarksCoveragePanel({
  coverage,
  onRecord,
  onComplete,
  canCreate,
}: {
  coverage: MarksCoverage;
  onRecord: (subjectId: number, category: string) => void;
  onComplete: (subjectId: number) => void;
  canCreate: boolean;
}) {
  const subjects = coverage.subjects;
  const label = new Map(coverage.categories.map((c) => [c.key, c.label]));
  return (
    <section
      aria-label="Report card coverage"
      data-testid="marks-coverage"
      className="rounded-2xl border border-gray-200 bg-white dark:border-white/10 dark:bg-gray-900"
    >
      <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-gray-100 px-4 py-3 dark:border-white/10">
        <div>
          <h3 className="text-sm font-semibold text-text-primary-light dark:text-text-primary-dark">Report card coverage</h3>
          <p className="text-xs text-text-secondary-light dark:text-text-secondary-dark">
            Each category of the report card needs at least one assessment with every mark recorded.
            {coverage.excluded.length > 0 && ` ${coverage.excluded.map((c) => c.label).join(", ")} isn't reviewed here: it's given once, in whichever term the school holds it.`}
          </p>
        </div>
        <p className="text-xs text-text-secondary-light dark:text-text-secondary-dark">
          {coverage.totals.subjects_with_gaps} of {coverage.totals.subjects} subject{coverage.totals.subjects === 1 ? "" : "s"} with gaps
        </p>
      </header>
      {subjects.length === 0 ? (
        <p className="px-4 py-6 text-sm text-text-secondary-light dark:text-text-secondary-dark">No subjects assigned to you this term.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-sm">
            <thead>
              <tr className="text-left text-xs text-text-secondary-light dark:text-text-secondary-dark">
                <th scope="col" className="px-4 py-2 font-medium">
                  Subject
                </th>
                {coverage.categories.map((c) => (
                  <th key={c.key} scope="col" className="px-3 py-2 font-medium" title={c.label}>
                    {c.short} <span className="hidden font-normal lg:inline">· {c.label}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {subjects.map((s) => (
                <tr key={s.subject_id} className="border-t border-gray-100 dark:border-white/5" data-testid={`coverage-row-${s.subject_id}`}>
                  <th scope="row" className="px-4 py-2.5 text-left font-medium text-text-primary-light dark:text-text-primary-dark">
                    <span className="block truncate max-w-[16rem]">{s.name}</span>
                    {s.code && <span className="block text-xs font-normal text-text-secondary-light dark:text-text-secondary-dark">{s.code}</span>}
                  </th>
                  {s.categories.map((c) => (
                    <td key={c.category} className="px-3 py-2.5 align-middle">
                      <CoverageCell
                        cell={c}
                        label={label.get(c.category) ?? c.category}
                        canCreate={canCreate}
                        onRecord={() => onRecord(s.subject_id, c.category)}
                        onComplete={() => onComplete(s.subject_id)}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function CoverageCell({
  cell,
  label,
  canCreate,
  onRecord,
  onComplete,
}: {
  cell: CategoryCoverage;
  label: string;
  canCreate: boolean;
  onRecord: () => void;
  onComplete: () => void;
}) {
  const detail = `${cell.assessments} assessment${cell.assessments === 1 ? "" : "s"}${cell.missing_marks ? `, ${cell.missing_marks} mark${cell.missing_marks === 1 ? "" : "s"} missing` : ""}`;
  if (cell.status === "none") {
    return canCreate ? (
      <button
        type="button"
        onClick={onRecord}
        aria-label={`Record ${label}`}
        className="inline-flex items-center gap-1 rounded-full border border-orange-200 px-2.5 py-1 text-xs font-semibold text-orange-700 hover:bg-orange-50 dark:border-orange-500/30 dark:text-orange-300 dark:hover:bg-orange-500/10"
      >
        <Plus className="h-3.5 w-3.5" aria-hidden /> Record
      </button>
    ) : (
      <span className="text-xs font-medium text-orange-700 dark:text-orange-300">{STATUS_TEXT.none}</span>
    );
  }
  if (cell.status === "incomplete") {
    return (
      <button
        type="button"
        onClick={onComplete}
        title={detail}
        className="inline-flex items-center gap-1 rounded-full border border-orange-200 px-2.5 py-1 text-xs font-semibold text-orange-700 hover:bg-orange-50 dark:border-orange-500/30 dark:text-orange-300 dark:hover:bg-orange-500/10"
      >
        <ListChecks className="h-3.5 w-3.5" aria-hidden /> {cell.missing_marks} missing
      </button>
    );
  }
  if (cell.status === "waiting") {
    return (
      <span title={detail} className="inline-flex items-center gap-1 text-xs text-text-secondary-light dark:text-text-secondary-dark">
        <Clock3 className="h-3.5 w-3.5" aria-hidden /> {STATUS_TEXT.waiting}
      </span>
    );
  }
  return (
    <span title={detail} className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 dark:text-blue-300">
      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> {cell.assessments}
    </span>
  );
}
