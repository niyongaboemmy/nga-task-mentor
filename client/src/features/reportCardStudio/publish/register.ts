/**
 * Command palette entries for the publish workflow: version history and
 * where the card is used. They need an overlay host in the Studio (the
 * publish step panel, the publish dialog, or <ManagerOverlays/> mounted by
 * the shell) and are disabled while none is mounted. Idempotent.
 */
import { registerCommands } from "../commands/registry";
import { toStoreDetail } from "../manager/api";
import { openBindings, openVersions, overlayHostMounted } from "../manager/overlays";
import { studioActions as A } from "../store/studioSlice";
import { PUBLISH_STRINGS as P } from "./strings";
import type { WireDetail } from "../manager/types";
import type { AppDispatch, RootState } from "../../../store";

let off: (() => void) | null = null;

/** The app store (or any { dispatch, getState }) lets the commands read fresh state and update the open template. */
export function registerPublishFeatures(store: { dispatch: AppDispatch; getState: () => RootState }): () => void {
  const { dispatch } = store;
  off?.();
  off = registerCommands(
    "publish.workflow",
    ({ state, actions }) => {
      const id = state.templateId;
      const t = state.template;
      if (id == null || !t) return [];
      const noHost = !overlayHostMounted();
      const adopt = (d: WireDetail) => {
        const st = store.getState().studio;
        if (st.templateId !== d.id) return;
        const detail = toStoreDetail(d, st.template);
        if (detail) dispatch(A.templateLoaded({ detail, brand: st.doc?.brand ?? {}, brandEtag: st.brandEtag, step: st.step }));
      };
      return [
        {
          id: "publish.history",
          name: P.step.history,
          group: P.step.status,
          keywords: ["versions", "restore", "compare"],
          disabled: noHost,
          run: () => openVersions({ templateId: id, name: t.name, canManage: !state.readOnly, etag: () => store.getState().studio.draftEtag, beforeRestore: () => actions.flush(), onDraftReplaced: adopt }),
        },
        {
          id: "publish.where",
          name: P.chooseWhere,
          group: P.step.status,
          keywords: ["bindings", "programme", "class", "used"],
          disabled: noHost || state.readOnly,
          run: () => openBindings(id, (bindings) => dispatch(A.templateMetaUpdated({ bindings }))),
        },
        { id: "publish.open", name: P.step.publish, group: P.step.status, disabled: state.readOnly, run: () => actions.openPublish() },
      ];
    },
    60,
  );
  return () => {
    off?.();
    off = null;
  };
}
