import { memo } from "react";
import { AlertTriangle, Check, Lock, RotateCw, Sparkles } from "lucide-react";
import type { Cell } from "../api/types";
import type { GridColumn } from "../model/columns";
import { displayValue, MISSING_STATES } from "../model/values";
import type { CellUi } from "../state/useDataEntry";
import { DE_STRINGS as T } from "../strings";

/**
 * One grid cell's face: the value, its completeness state (amber dashed
 * "Add" when required and missing, grey dash when optional, blue dashed
 * when an AI draft waits, red outline when invalid) and the save state
 * (saving dot, saved tick, error with Retry).
 */
function GridCellFace({
  col,
  cell,
  ui,
  editable,
  duplicate,
  cardId,
  onRetry,
}: {
  cardId: number;
  col: GridColumn;
  cell: Cell | undefined;
  ui: CellUi | undefined;
  editable: boolean;
  duplicate: boolean;
  onRetry: (cardId: number, colId: string) => void;
}) {
  if (!cell) return <span className="text-text-secondary-light/50 dark:text-text-secondary-dark/40">·</span>;
  if (ui?.status === "drafting") {
    return (
      <span className="block space-y-1 py-0.5" aria-label={T.states.drafting}>
        <span className="block h-2.5 w-11/12 animate-pulse rounded-full bg-blue-100 motion-reduce:animate-none dark:bg-blue-500/20" />
        <span className="block h-2.5 w-2/3 animate-pulse rounded-full bg-blue-100 motion-reduce:animate-none dark:bg-blue-500/20" />
      </span>
    );
  }
  const text = displayValue(col, cell);
  const missing = MISSING_STATES.has(cell.state) && cell.state !== "invalid" && cell.state !== "draft";
  const error = ui?.status === "error" ? ui.message : cell.state === "invalid" ? cell.error : null;
  const clamp = col.editor === "longtext" ? "line-clamp-2 whitespace-normal break-words" : "truncate";

  let face: React.ReactNode;
  if (cell.state === "waived") {
    face = (
      <span className="italic text-text-secondary-light dark:text-text-secondary-dark" title={cell.waiver ? T.drawer.waived(cell.waiver.reason) : undefined}>
        {T.states.waived}
      </span>
    );
  } else if (missing && !text) {
    face = editable ? (
      <span className="flex h-full min-h-[24px] items-center justify-center rounded-lg border border-dashed border-amber-400 px-1 text-[11px] font-semibold text-amber-700 dark:border-amber-500/60 dark:text-amber-300">
        + {T.grid.add}
      </span>
    ) : (
      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-300">
        <span className="h-1.5 w-1.5 rounded-full bg-amber-500" /> {T.states.missing}
      </span>
    );
  } else if (!text) {
    face = <span className="text-text-secondary-light/60 dark:text-text-secondary-dark/50">—</span>;
  } else if (cell.state === "draft") {
    face = (
      <span className={`block rounded-lg border border-dashed border-blue-400 px-1.5 py-0.5 text-text-primary-light dark:border-blue-400/60 dark:text-text-primary-dark ${clamp}`} title={T.drawer.draftHelp}>
        <Sparkles className="mr-1 inline h-3 w-3 text-blue-600 dark:text-blue-400" aria-label={T.drawer.draftBadge} />
        {text}
      </span>
    );
  } else {
    face = (
      <span className={`block ${col.editor === "readonly" ? "text-text-secondary-light dark:text-text-secondary-dark" : "text-text-primary-light dark:text-text-primary-dark"} ${clamp} ${col.editor === "number" ? "text-right tabular-nums" : ""}`}>
        {text}
      </span>
    );
  }

  return (
    <span className={`relative block ${error ? "rounded-lg outline outline-1 outline-red-400 dark:outline-red-500/70" : ""}`} title={error ?? (col.editor === "longtext" && text ? text : undefined)}>
      {face}
      <span className="pointer-events-none absolute -right-1 -top-1 flex items-center gap-0.5">
        {duplicate && cell.state !== "waived" ? <AlertTriangle className="h-3 w-3 text-amber-500" aria-label={T.drawer.duplicate} /> : null}
        {!editable && col.editor !== "readonly" && cell.editable === false && !missing ? <Lock className="h-2.5 w-2.5 text-gray-400" aria-hidden="true" /> : null}
        {ui?.status === "saving" ? <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-blue-500 motion-reduce:animate-none" aria-label={ui.message ?? T.states.saving} /> : null}
        {ui?.status === "saved" ? <Check className="h-3 w-3 text-blue-600 dark:text-blue-400" aria-label={T.states.saved} /> : null}
      </span>
      {ui?.status === "error" && ui.retry ? (
        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.stopPropagation();
            onRetry(cardId, col.id);
          }}
          className="absolute -bottom-1 -right-1 grid h-4 w-4 place-items-center rounded-full bg-red-600 text-white hover:bg-red-700"
          aria-label={T.grid.retry}
          title={T.grid.retry}
        >
          <RotateCw className="h-2.5 w-2.5" />
        </button>
      ) : null}
    </span>
  );
}

export default memo(GridCellFace);
