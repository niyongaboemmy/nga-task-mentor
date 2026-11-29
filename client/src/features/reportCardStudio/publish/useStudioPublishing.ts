/**
 * Studio-side helpers shared by the publish dialog and the publish step
 * panel: where the open template is used (with names), changing it, the
 * version history with restore into the open draft, and applying a fresh
 * server detail to the store.
 */
import { useCallback } from "react";
import { useStore } from "react-redux";
import type { RootState } from "../../../store";
import { useStudio, useStudioDispatch } from "../store/hooks";
import { hasUnsaved } from "../store/selectors";
import { studioActions as A } from "../store/studioSlice";
import { useStudioActions } from "../shell/actionsContext";
import { toStoreDetail } from "../manager/api";
import { bindingLabel } from "../manager/bindingsFlow";
import { useDirectory } from "../manager/directory";
import { openBindings, openVersions } from "../manager/overlays";
import type { TemplateBinding, WireDetail } from "../manager/types";
import { PUBLISH_STRINGS as P } from "./strings";

export function useStudioPublishing() {
  const dispatch = useStudioDispatch();
  const store = useStore<RootState>();
  const actions = useStudioActions();
  const templateId = useStudio((s) => s.templateId);
  const template = useStudio((s) => s.template);
  const draftEtag = useStudio((s) => s.draftEtag);
  const readOnly = useStudio((s) => s.readOnly);
  const unsaved = useStudio((s) => hasUnsaved(s));
  const { state: dirState } = useDirectory();
  const dir = dirState.status === "ready" ? dirState.data : null;
  const bindings: TemplateBinding[] = template?.bindings ?? [];
  const labels = bindings.map((b) => bindingLabel(dir, b));

  const setBindings = useCallback((b: TemplateBinding[]) => dispatch(A.templateMetaUpdated({ bindings: b })), [dispatch]);

  const chooseWhere = useCallback(() => {
    if (templateId != null) openBindings(templateId, setBindings);
  }, [templateId, setBindings]);

  /** Replace the open draft with a server copy (after a restore or its Undo); read at call time. */
  const adoptDetail = useCallback(
    (d: WireDetail) => {
      const st = store.getState().studio;
      if (st.templateId !== d.id) return;
      const detail = toStoreDetail(d, st.template);
      if (detail) dispatch(A.templateLoaded({ detail, brand: st.doc?.brand ?? {}, brandEtag: st.brandEtag, step: st.step }));
    },
    [dispatch, store],
  );

  const openHistory = useCallback(() => {
    if (templateId == null || !template) return;
    openVersions({
      templateId,
      name: template.name,
      canManage: !readOnly,
      etag: () => store.getState().studio.draftEtag,
      beforeRestore: () => actions.flush(),
      onDraftReplaced: adoptDetail,
    });
  }, [templateId, template, readOnly, store, actions, adoptDetail]);

  return { templateId, template, draftEtag, readOnly, unsaved, dir, bindings, labels, setBindings, chooseWhere, openHistory, adoptDetail, unsavedReason: unsaved ? P.step.unsavedForRestore : null };
}
