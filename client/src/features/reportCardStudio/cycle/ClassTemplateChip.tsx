import { LayoutTemplate } from "lucide-react";
import Tooltip from "../../../components/ui/Tooltip";
import { Skeleton } from "../../../components/ui/Skeleton";
import { useDelayedFlag } from "../hooks/useDelayedFlag";
import type { ClassTemplates } from "./classTemplates";
import { CYCLE_TEMPLATE_STRINGS as S } from "./strings";

/**
 * The template and version a class's cards use, on the cycle page and the
 * workbench header (plan Phase 8). A year card on another template is
 * named too.
 */
export default function ClassTemplateChip({ value, loading, className = "" }: { value: ClassTemplates | undefined; loading?: boolean; className?: string }) {
  const showSkeleton = useDelayedFlag(!!loading);
  if (loading) return showSkeleton ? <Skeleton className={`h-6 w-36 rounded-full ${className}`} /> : <span className={`inline-block h-6 w-36 ${className}`} aria-hidden="true" />;
  if (!value) return null;
  const t = value.termly;
  const a = value.annual;
  const legacy = !t || t.legacy;
  const label = !t ? S.none : t.legacy ? S.legacy : S.version(t.template_name, t.version);
  const yearDiffers = !!a && !a.legacy && (!t || a.version_id !== t.version_id);
  const tip = `${legacy ? S.tipLegacy : S.tipTermly}${yearDiffers ? ` ${S.tipYear}` : ""}`;
  return (
    <Tooltip label={tip}>
      <span
        className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${
          legacy
            ? "border-gray-200 text-text-secondary-light dark:border-panel-line dark:text-text-secondary-dark"
            : "border-blue-200 bg-primary-soft text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-300"
        } ${className}`}
        aria-label={`${S.label}: ${label}${yearDiffers ? `. ${S.year(a!.template_name, a!.version)}` : ""}`}
        tabIndex={0}
      >
        <LayoutTemplate size={12} aria-hidden="true" />
        <span className="truncate">{label}</span>
        {yearDiffers ? <span className="truncate opacity-75">· {S.year(a!.template_name, a!.version)}</span> : null}
      </span>
    </Tooltip>
  );
}
