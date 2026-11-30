/**
 * Build the open card again from its example, inside the Studio: save
 * pending edits, run the build (the server saves the result as the draft),
 * put the new draft into the store and keep one Undo that writes the
 * previous draft back. Shared by the Start step and the canvas panel.
 */
import { useCallback } from "react";
import { useStore } from "react-redux";
import type { RootState } from "../../../store";
import type { TemplateDefinition } from "../../../vendor/report-card-engine";
import { toStudioError } from "../api/errors";
import { studioSession } from "../canvas/session";
import { managerApi } from "../manager/api";
import { useStudioActions } from "../shell/actionsContext";
import { useStudioDispatch } from "../store/hooks";
import { studioActions as A } from "../store/studioSlice";
import { notify } from "../ui/notify";
import { buildErrorText, isAborted, providerName, runBuild } from "./aiBuild";
import { REFERENCE_STRINGS } from "./strings";

const B = REFERENCE_STRINGS.build;

export function useStudioRebuild() {
  const store = useStore<RootState>();
  const dispatch = useStudioDispatch();
  const actions = useStudioActions();

  /** Put a server-saved draft into the store (no history: the build's own Undo covers it). */
  const adopt = useCallback(
    (templateId: number, draft: TemplateDefinition, etag: string) => {
      const st = store.getState().studio;
      if (st.templateId !== templateId || !st.template || !st.doc) return;
      const template = {
        ...st.template,
        has_unpublished_edits: true,
        draft_updated_at: new Date().toISOString(),
        thumbnail: draft,
      };
      dispatch(
        A.templateLoaded({
          detail: { template, draft, live: st.live, etag },
          brand: st.doc.brand,
          brandEtag: st.brandEtag,
          step: st.step,
        }),
      );
    },
    [dispatch, store],
  );

  const rebuild = useCallback(async (): Promise<boolean> => {
    const st = store.getState().studio;
    const id = st.templateId;
    if (id == null || !st.doc || st.readOnly) return false;
    if (!(await actions.flush())) {
      notify.error(B.saveFirst, {
        actionLabel: B.retry,
        onAction: () => void rebuild(),
      });
      return false;
    }
    const previous = store.getState().studio.doc?.draft ?? st.doc.draft;
    let result;
    try {
      result = await runBuild(id);
    } catch (e) {
      if (isAborted(e)) {
        notify.info(B.stoppedShort);
        return false;
      }
      const { message, detail } = buildErrorText(e);
      studioSession.setAiBuildFailed(id, detail ? `${message}. ${detail}` : message);
      notify.error(message, {
        detail,
        actionLabel: B.retry,
        onAction: () => void rebuild(),
      });
      return false;
    }
    let etag = result.draft_etag;
    if (!etag) {
      try {
        etag = (await managerApi.get(id)).etag ?? "";
      } catch {
        etag = "";
      }
    }
    adopt(id, result.definition, etag);

    let undone = false;
    const undo = async () => {
      if (undone) return;
      undone = true;
      try {
        await actions.flush();
        const now = store.getState().studio.draftEtag;
        const saved = await managerApi.saveDraft(id, previous, now);
        adopt(id, previous, saved.etag || now || "");
        studioSession.setAiBuild(id, null);
        notify.info(B.undone);
      } catch (e) {
        undone = false;
        notify.error(B.undoFailed, {
          detail: toStudioError(e).message,
          actionLabel: B.retry,
          onAction: () => void undo(),
        });
      }
    };
    const provider = providerName(result.provider);
    studioSession.setAiBuild(
      id,
      {
        built: result.built,
        check: result.check,
        provider,
        model: result.model,
        ms: result.ms,
      },
      () => void undo(),
    );
    studioSession.setCompare(true);
    notify.success(B.rebuilt(provider), { undo: () => void undo() });
    return true;
  }, [actions, adopt, store]);

  return { rebuild };
}
