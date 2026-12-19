/**
 * The Studio frame (plan 8.1): top bar, guide · canvas · properties on one
 * screen (only pane bodies scroll), drawers at <= 1240 px and <= 860 px,
 * the ⋯ menu, overlays (palette, keyboard map, publish, full screen,
 * conflict) and the actions every part of the Studio uses.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useStore } from "react-redux";
import { useNavigate } from "react-router-dom";
import type { RootState } from "../../../store";
import { BLOCKS } from "../../../vendor/report-card-engine";
import { studioApi } from "../api/studioApi";
import { toStudioError } from "../api/errors";
import { studioActions as A } from "../store/studioSlice";
import { applyEngineFix, applyEngineFixes, editDoc, editTheme, loadSample, redo as redoThunk, undo as undoThunk } from "../store/thunks";
import { useStudio, useStudioDispatch } from "../store/hooks";
import { CONFLICT_TOAST, useTemplateDraft } from "../hooks/useTemplateDraft";
import { useThemePreference } from "../hooks/useThemePreference";
import { useStudioBreakpoints } from "../hooks/useMediaQuery";
import { StudioActionsContext, type StudioActions } from "./actionsContext";
import { StudioResultProvider } from "./resultContext";
import { stepRegistry } from "./stepRegistry";
import { registerDefaultSteps } from "./defaultSteps";
import { registerDefaultPanels } from "./defaultPanels";
import { registerDefaultCommands } from "../commands/defaultCommands";
import CommandPalette from "../commands/CommandPalette";
import TopBar from "./TopBar";
import GuidePane from "./GuidePane";
import CanvasPane from "./CanvasPane";
import PropertiesPane from "./PropertiesPane";
import MoreMenu from "./MoreMenu";
import { FullScreenPreview } from "../preview";
import { PublishDialog, registerPublishFeatures } from "../publish";
import { ManagerOverlays } from "../manager";
import { StudioGuideHost } from "../guide";
import SubjectWeightHost from "../canvas/SubjectWeightHost";
import ConflictDialog, { type ConflictChoice } from "../ui/ConflictDialog";
import KeyboardMapDialog from "../ui/KeyboardMapDialog";
import ExplainBubble from "../ui/ExplainBubble";
import StudioPortal from "../ui/StudioPortal";
import AssetEditor from "../brand/assets/AssetEditor";
import StudioStyles from "../ui/StudioStyles";
import { PaneTransition } from "../ui/motion";
import { StudioToaster, notify } from "../ui/notify";
import { STUDIO_STRINGS as T } from "../ui/strings";
import { useStudioKeyboard } from "./useStudioKeyboard";
import { useTheme } from "../../../contexts/ThemeContext";
import { registerStudioIntegration } from "../integration";

registerDefaultSteps();
registerDefaultPanels();
registerDefaultCommands();
// Phases 6, 7, 8 and 10 plug in through the registries (after the defaults, so they replace them by id).
registerStudioIntegration();

const TEMPLATES_PATH = "/report-cards/templates";

function Drawer({ open, side, label, onClose, children }: { open: boolean; side: "left" | "right"; label: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const t = setTimeout(() => ref.current?.querySelector<HTMLElement>("button, input, select, [tabindex]")?.focus(), 30);
    return () => {
      clearTimeout(t);
      prev?.focus?.();
    };
  }, [open]);
  return (
    <StudioPortal>
      {open ? <div className="rcs-scrim" onClick={onClose} aria-hidden="true" /> : null}
      <PaneTransition open={open} side={side} label={label} className={`rcs-pane rcs-drawer ${side}`} onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), onClose())}>
        <div ref={ref} className="contents">
          {children}
        </div>
      </PaneTransition>
    </StudioPortal>
  );
}

export default function StudioShell() {
  const dispatch = useStudioDispatch();
  const store = useStore<RootState>();
  const navigate = useNavigate();
  const { theme } = useTheme();
  const draftApi = useTemplateDraft();
  const { pref, cycle } = useThemePreference();
  const { medium, narrow } = useStudioBreakpoints();
  const [palette, setPalette] = useState(false);
  const [keymap, setKeymap] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [propsOpen, setPropsOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [bubble, setBubble] = useState<{ x: number; y: number; title: string; text: string } | null>(null);
  const [announce, setAnnounce] = useState("");
  const ui = useStudio((s) => s.ui);
  const conflict = useStudio((s) => s.conflict);
  const mine = useStudio((s) => s.doc?.draft ?? null);
  const get = useCallback(() => store.getState().studio, [store]);
  useEffect(() => registerPublishFeatures(store), [store]);

  // Close drawers that no longer apply at this width.
  useEffect(() => {
    if (!medium) setPropsOpen(false);
    if (!narrow) {
      setGuideOpen(false);
      setMenuOpen(false);
    }
  }, [medium, narrow]);

  const actions = useMemo<StudioActions>(() => {
    const a: StudioActions = {
      edit(label, recipe, opts = {}) {
        const entry = dispatch(editDoc(label, recipe, opts));
        if (!entry) return false;
        if (!opts.quiet) notify.undo(label, () => a.undo());
        return true;
      },
      editTheme(label, recipe, opts = {}) {
        const entry = dispatch(editTheme(label, recipe, opts));
        if (!entry) return false;
        if (!opts.quiet) notify.undo(label, () => a.undo());
        return true;
      },
      undo() {
        const label = dispatch(undoThunk());
        notify.info(label ? T.undone(label) : T.nothingToUndo);
      },
      redo() {
        const label = dispatch(redoThunk());
        notify.info(label ? T.redone(label) : T.nothingToRedo);
      },
      applyFix(fix) {
        const entry = dispatch(applyEngineFix(fix));
        if (entry) notify.undo(T.props.fixApplied(fix.label), () => a.undo());
        else notify.error(T.props.fixFailed);
        return !!entry;
      },
      applyFixes(fixes) {
        const res = dispatch(applyEngineFixes(fixes, T.props.appliedAll(fixes.length)));
        if (res.applied) notify.undo(T.props.appliedAll(res.applied), () => a.undo());
        else notify.error(T.props.fixFailed);
        return res.applied;
      },
      goStep(n) {
        const steps = stepRegistry.list();
        const k = Math.max(1, Math.min(steps.length || 1, n));
        dispatch(A.stepSet(k));
        const s = steps[k - 1];
        if (s?.device) dispatch(A.viewChanged({ device: s.device }));
        setGuideOpen(false);
      },
      nextStep() {
        a.goStep(get().step + 1);
      },
      prevStep() {
        a.goStep(get().step - 1);
      },
      select(sel) {
        dispatch(A.selectionSet(sel));
        // Name what was selected ("Grading scale selected", "Column Grade selected"), so the live region
        // announces each new selection instead of repeating "Block selected".
        if (sel) {
          const blockType = sel.type === "block" ? get().doc?.draft.layout.blocks.find((b) => b.id === sel.id)?.type : undefined;
          const extra = (sel.meta?.text || "").replace(/\s+/g, " ").trim().slice(0, 60);
          const what =
            sel.type === "block"
              ? (blockType && BLOCKS[blockType]) || T.props.block
              : sel.type === "line"
                ? (T.lines as Record<string, string>)[sel.id] || T.props.line
                : sel.type === "column"
                  ? [T.props.column, extra].filter(Boolean).join(" ")
                  : sel.type === "cell"
                    ? [T.props.result, extra].filter(Boolean).join(" ")
                    : T.props.text;
          setAnnounce(T.canvas.selected(what));
        }
      },
      setMode(mode, opts = {}) {
        dispatch(A.viewChanged({ mode }));
        if (!opts.quiet) notify.info(mode === "preview" ? T.canvas.previewToast : T.canvas.editToast);
      },
      setDevice(device) {
        dispatch(A.viewChanged({ device }));
      },
      setCard(card) {
        dispatch(A.viewChanged({ card }));
        dispatch(A.selectionSet(null));
      },
      stepLearner(dir) {
        const st = get();
        const list = st.sample.data?.students || [];
        if (!list.length) return;
        const i = list.findIndex((x) => String(x.id) === String(st.view.studentId));
        dispatch(A.viewChanged({ studentId: list[(i + dir + list.length) % list.length].id }));
      },
      setZoom(zoom) {
        dispatch(A.viewChanged({ zoom }));
      },
      toggleProblems() {
        const on = !get().view.problems;
        dispatch(A.viewChanged({ problems: on }));
        notify.info(on ? T.canvas.problemsOn : T.canvas.problemsOff);
      },
      setScope(scope) {
        dispatch(A.scopeSet(scope));
        notify.info(scope === "card" ? T.scope.card : T.scope.school);
      },
      openPalette: () => setPalette(true),
      openKeyboardMap: () => setKeymap(true),
      openPublish() {
        if (get().readOnly) {
          notify.error(T.errors.forbidden);
          return;
        }
        setGuideOpen(false);
        setPropsOpen(false);
        dispatch(A.uiSet({ publishOpen: true }));
      },
      openFullScreen(all = false) {
        setBubble(null);
        dispatch(A.uiSet({ fullScreen: true, fullScreenAll: all }));
      },
      closeFullScreen: () => dispatch(A.uiSet({ fullScreen: false })),
      openGuide: () => setGuideOpen(true),
      openProperties: () => {
        if (window.matchMedia("(max-width: 1240px)").matches) setPropsOpen(true);
      },
      closeOverlays() {
        setPalette(false);
        setKeymap(false);
        setGuideOpen(false);
        setPropsOpen(false);
        setMenuOpen(false);
        setBubble(null);
      },
      goTemplates() {
        void draftApi.flush().then(() => navigate(TEMPLATES_PATH));
      },
      retrySample() {
        void dispatch(loadSample({})).then((err) => {
          if (err) notify.error(err.message, { actionLabel: T.errors.retry, onAction: () => a.retrySample() });
        });
      },
      chooseClass(id) {
        void dispatch(loadSample({ class_group_id: id })).then((err) => {
          if (err) notify.error(err.message, { actionLabel: T.errors.retry, onAction: () => a.chooseClass(id) });
        });
      },
      flush: () => draftApi.flush(),
      retrySave: () => draftApi.retryNow(),
      showExplain(x, y, title, text) {
        setBubble({ x, y, title, text });
      },
    };
    return a;
  }, [dispatch, draftApi, get, navigate]);

  const closeTop = useCallback((): boolean => {
    if (bubble) return setBubble(null), true;
    if (menuOpen) return setMenuOpen(false), true;
    if (palette) return setPalette(false), true;
    if (keymap) return setKeymap(false), true;
    if (propsOpen) return setPropsOpen(false), true;
    if (guideOpen) return setGuideOpen(false), true;
    return false;
  }, [bubble, menuOpen, palette, keymap, propsOpen, guideOpen]);
  const kbOpts = useMemo(
    () => ({ layerOpen: keymap || ui.publishOpen || !!conflict, closeTop, paletteOpen: palette, togglePalette: () => setPalette((p) => !p) }),
    [keymap, ui.publishOpen, conflict, closeTop, palette],
  );
  useStudioKeyboard(actions, kbOpts);

  // Hide the explain bubble when the canvas scrolls or anything else is clicked.
  useEffect(() => {
    if (!bubble) return;
    const hide = () => setBubble(null);
    const scroller = document.getElementById("rcs-canvas-scroll");
    scroller?.addEventListener("scroll", hide, { passive: true });
    const t = setTimeout(() => document.addEventListener("pointerdown", hide), 0);
    return () => {
      clearTimeout(t);
      scroller?.removeEventListener("scroll", hide);
      document.removeEventListener("pointerdown", hide);
    };
  }, [bubble]);

  const onConflict = async (c: ConflictChoice) => {
    const st = get();
    notify.dismiss(CONFLICT_TOAST);
    if (c === "keep_mine") {
      dispatch(A.conflictKeepMine());
      const ok = await draftApi.flush();
      if (ok) notify.success(T.conflict.kept);
      return;
    }
    if (c === "use_theirs") {
      dispatch(A.conflictUseTheirs());
      notify.success(T.conflict.reloaded);
      return;
    }
    if (st.templateId == null || !st.doc) return;
    const name = T.conflict.copyName(st.doc.name).slice(0, 120);
    try {
      const created = await studioApi.create({ from: `template:${st.templateId}`, name });
      await studioApi.saveDraft(created.template.id, { definition: st.doc.draft, name }, created.etag);
      dispatch(A.conflictUseTheirs());
      notify.success(T.conflict.copied(name));
      navigate(`${TEMPLATES_PATH}/${created.template.id}`);
    } catch (e) {
      const err = toStudioError(e);
      notify.error(err.message, { actionLabel: T.errors.retry, onAction: () => void onConflict("copy_mine") });
    }
  };

  return (
    <StudioResultProvider>
      <StudioActionsContext.Provider value={actions}>
        <div className={`rcs-root${theme === "dark" ? " rcs-dark" : ""}`}>
          <StudioStyles />
          <div className="rcs-app">
            <TopBar themePref={pref} onCycleTheme={() => notify.info(T.theme.toast[cycle()])} onOpenMenu={() => setMenuOpen((o) => !o)} menuOpen={menuOpen} />
            {narrow ? null : (
              <aside className="rcs-pane rcs-rail" aria-label={T.steps}>
                <GuidePane />
              </aside>
            )}
            <CanvasPane />
            {medium ? null : (
              <aside className="rcs-pane rcs-insp" aria-label={T.props.eyebrow}>
                <PropertiesPane />
              </aside>
            )}
          </div>
          {narrow ? (
            <Drawer open={guideOpen} side="left" label={T.steps} onClose={() => setGuideOpen(false)}>
              <GuidePane />
            </Drawer>
          ) : null}
          {medium ? (
            <Drawer open={propsOpen} side="right" label={T.props.eyebrow} onClose={() => setPropsOpen(false)}>
              <PropertiesPane />
            </Drawer>
          ) : null}
          {menuOpen ? <MoreMenu onClose={() => setMenuOpen(false)} themePref={pref} onCycleTheme={() => notify.info(T.theme.toast[cycle()])} /> : null}
          {palette ? <CommandPalette actions={actions} onClose={() => setPalette(false)} /> : null}
          {keymap ? <KeyboardMapDialog onClose={() => setKeymap(false)} /> : null}
          {ui.publishOpen ? <PublishDialog onClose={() => dispatch(A.uiSet({ publishOpen: false }))} /> : null}
          {ui.fullScreen ? <FullScreenPreview all={ui.fullScreenAll} onClose={() => dispatch(A.uiSet({ fullScreen: false }))} /> : null}
          {conflict && mine ? <ConflictDialog theirs={conflict.theirs} mine={mine} onChoose={onConflict} /> : null}
          {bubble ? <ExplainBubble {...bubble} /> : null}
          <span className="sr-only" role="status" aria-live="polite">
            {announce}
          </span>
          <ManagerOverlays />
          <StudioGuideHost />
          <SubjectWeightHost />
          <AssetEditor />
          <StudioToaster />
        </div>
      </StudioActionsContext.Provider>
    </StudioResultProvider>
  );
}
