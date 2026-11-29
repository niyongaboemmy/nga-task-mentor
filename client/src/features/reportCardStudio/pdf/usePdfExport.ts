/**
 * The Studio's PDF export action: one learner's card or the whole class,
 * with a progress toast ("Preparing 32 cards… 12/32"), a success toast and an
 * error toast with Retry. Uses the unsaved draft, the class picked for the
 * preview and the card shown (a term or the year).
 */
import { useCallback, useState } from "react";
import { useStore } from "react-redux";
import { notify } from "../ui/notify";
import { exportTemplatePdf, saveBlob, type PdfExportBody } from "./exportPdf";
import { PDF_EXPORT_STRINGS as S } from "./strings";
import type { RootState } from "../../../store";
import { trackStudio } from "../telemetry/telemetry";

const TOAST_ID = "rcs-pdf-export";
let running = false;

function bodyFor(state: RootState["studio"], scope: PdfExportBody["scope"]): PdfExportBody | null {
  if (!state.doc || state.templateId == null) return null;
  const card = state.view.card;
  const term = card === "year" ? null : Number(card.slice(1));
  return {
    scope,
    class_group_id: state.sample.classGroupId,
    term: Number.isFinite(term as number) ? term : null,
    view: card === "year" ? "annual" : "termly",
    student_id: scope === "card" ? state.view.studentId : null,
    definition: state.doc.draft,
  };
}

/** Run an export (also used by the ⌘K commands, outside React). */
export async function runPdfExport(getState: () => RootState["studio"], scope: PdfExportBody["scope"]): Promise<boolean> {
  if (running) {
    notify.info(S.busy);
    return false;
  }
  const state = getState();
  const body = bodyFor(state, scope);
  if (!body || state.templateId == null) return false;
  if (state.sample.fallback || state.sample.classGroupId == null) {
    notify.info(S.needClass);
    return false;
  }
  running = true;
  trackStudio(`pdf_${scope}`);
  const id = notify.loading(scope === "class" ? S.preparingPackUnknown : S.preparingCard, TOAST_ID);
  try {
    const out = await exportTemplatePdf(state.templateId, body, (done, total) => {
      if (scope === "class") notify.progress(id, total ? S.preparingPack(total, done) : S.preparingPackUnknown);
    });
    saveBlob(out.blob, out.fileName);
    notify.done(id, scope === "class" ? S.readyPack(out.cards ?? 0) : S.readyCard);
    return true;
  } catch (e) {
    notify.dismiss(id);
    const err = e as { code?: string; message?: string };
    notify.error(S.failed, {
      detail: err.code === "STREAM_CUT" ? S.cut : err.message,
      actionLabel: S.retry,
      onAction: () => void runPdfExport(getState, scope),
    });
    return false;
  } finally {
    running = false;
  }
}

export function usePdfExport() {
  const store = useStore<RootState>();
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async (scope: PdfExportBody["scope"]) => {
      setBusy(true);
      try {
        return await runPdfExport(() => store.getState().studio, scope);
      } finally {
        setBusy(false);
      }
    },
    [store],
  );
  return { busy, run };
}
