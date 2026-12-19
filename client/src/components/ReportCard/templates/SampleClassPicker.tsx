import { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { Select } from "../../ui/Select";
import { Skeleton } from "../../ui/Skeleton";
import { useTermYearSelector } from "../../../hooks/useTermYearSelector";
import { ReportCardWorkflowApi, apiMessage } from "../../../services/reportCardWorkflowApi";

/**
 * "Sample with": what the sample card lists. Example subjects (made up), every
 * subject of the school, or one class's own subjects. The classes are this
 * term's, as on the Report cards page.
 */

/** "example", "all", or a class id as text. */
export type SamplePick = string;

export default function SampleClassPicker({ value, onChange, disabled = false }: { value: SamplePick; onChange: (next: SamplePick) => void; disabled?: boolean }) {
  const { term, academicYear, loading: periodLoading } = useTermYearSelector();
  const [classes, setClasses] = useState<Array<{ id: number; label: string }> | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!term || !academicYear) {
      if (!periodLoading) setLoading(false);
      return;
    }
    let live = true;
    setLoading(true);
    ReportCardWorkflowApi.cycles({ term, academic_year: academicYear })
      .then((res) => {
        if (!live) return;
        setClasses(
          res.data.classes
            .map((c) => ({ id: c.class_group_id, label: c.grade_name && !c.name.includes(c.grade_name) ? `${c.name} · ${c.grade_name}` : c.name }))
            .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true })),
        );
      })
      .catch((e) => {
        if (!live) return;
        setClasses([]);
        toast.error(apiMessage(e, "Couldn't load the classes."));
      })
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [term, academicYear, periodLoading]);

  return (
    <div className="flex min-w-0 items-center gap-2">
      <span id="sample-with-label" className="flex-none text-sm font-medium text-text-primary-light dark:text-text-primary-dark">
        Sample with
      </span>
      {loading ? (
        <span data-testid="sample-classes-skeleton">
          <Skeleton className="h-10 w-48 rounded-xl" />
        </span>
      ) : (
        <Select size="sm" variant="outline" value={value} onValueChange={onChange} disabled={disabled} aria-labelledby="sample-with-label" data-testid="sample-class-picker" className="w-56 max-w-full">
          <option value="example">Example subjects</option>
          <option value="all">All subjects</option>
          {(classes ?? []).length > 0 && (
            <optgroup label="A class's subjects">
              {(classes ?? []).map((c) => (
                <option key={c.id} value={String(c.id)}>
                  {c.label}
                </option>
              ))}
            </optgroup>
          )}
        </Select>
      )}
    </div>
  );
}
