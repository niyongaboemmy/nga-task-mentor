/**
 * ⌘K commands of the guided steps (registered with registerCommands).
 * They reuse the same undoable edits as the step controls.
 */
import { setBlockShown, toggleIn, validate } from "../../../vendor/report-card-engine";
import type { DecisionMode } from "../../../vendor/report-card-engine";
import type { CommandContext, StudioCommand } from "../commands/registry";
import { stepRegistry } from "../shell/stepRegistry";
import type { StudioActions } from "../shell/actionsContext";
import { notify } from "../ui/notify";
import { studioSession } from "../canvas/session";
import { brandKitTarget, openBrandKit } from "./designSections";
import { BINDINGS_GROUP_ID } from "./BindingChips";
import { SMART_START_INPUT_ID } from "./StartStep";
import { GUIDE_STRINGS } from "./strings";

const C = GUIDE_STRINGS.commands;
const M = GUIDE_STRINGS.marks;

function goStepId(actions: StudioActions, id: string, focus?: string) {
  const i = stepRegistry.list().findIndex((s) => s.id === id);
  if (i < 0) return;
  actions.goStep(i + 1);
  if (focus)
    setTimeout(() => {
      const el = document.getElementById(focus);
      el?.scrollIntoView({ block: "center" });
      el?.focus({ preventScroll: true });
    }, 260);
}

export function guideCommands({ state, actions }: CommandContext): StudioCommand[] {
  const doc = state.doc;
  if (!doc) return [];
  const d = doc.draft;
  const ro = state.readOnly;
  const out: StudioCommand[] = [
    { id: "phase6.smart", name: C.smartStart, hint: GUIDE_STRINGS.start.label, group: C.group, keywords: ["describe", "set up", "ai"], disabled: ro, run: () => goStepId(actions, "start", SMART_START_INPUT_ID) },
    { id: "phase6.reference", name: C.referencePhoto, hint: GUIDE_STRINGS.start.label, group: C.group, keywords: ["photo", "old card", "compare", "copy"], run: () => goStepId(actions, "start") },
    { id: "phase6.dryrun", name: C.dryRun, hint: C.publish, group: C.group, keywords: ["what changes", "compare", "live"], run: () => goStepId(actions, "publish") },
    { id: "phase6.bindings", name: C.bindings, hint: C.publish, group: C.group, keywords: ["programme", "binding", "use for"], disabled: ro, run: () => goStepId(actions, "publish", BINDINGS_GROUP_ID) },
  ];
  const session = studioSession.get();
  if (session.reference)
    out.push({
      id: "phase6.reference.toggle",
      name: session.compare ? C.hideReference : C.showReference,
      hint: GUIDE_STRINGS.start.label,
      group: C.group,
      run: () => {
        studioSession.setCompare(!session.compare);
        notify.info(session.compare ? GUIDE_STRINGS.start.referenceHidden : GUIDE_STRINGS.start.referenceShown);
      },
    });
  if (!ro) {
    const sum = validate(d).find((i) => i.code === "V1_WEIGHTS_SUM");
    if (sum?.fix) out.push({ id: "phase6.balance", name: C.balance, hint: C.marks, group: C.group, keywords: ["weights", "100"], run: () => void actions.applyFix(sum.fix!) });
    out.push({
      id: "phase6.rank",
      name: d.calculation.rank.enabled ? C.rankOff : C.rankOn,
      hint: C.marks,
      group: C.group,
      keywords: ["position", "rank"],
      run: () =>
        void actions.edit(d.calculation.rank.enabled ? M.rankOff : M.rankOn, (x) => {
          const on = !x.draft.calculation.rank.enabled;
          x.draft.calculation.rank.enabled = on;
          toggleIn(x.draft.layout.table.summary, "position", on);
        }),
    });
    for (const [mode, label] of M.decisionModes) {
      if (mode === d.calculation.decision.mode) continue;
      out.push({
        id: `phase6.decision.${mode}`,
        name: C.decision(label),
        hint: C.marks,
        group: C.group,
        keywords: ["decision", "promoted"],
        run: () =>
          void actions.edit(M.decisionChanged, (x) => {
            const dec = x.draft.calculation.decision;
            dec.mode = mode as DecisionMode;
            if (mode !== "none" && dec.options.length < 2) dec.options = ["Promoted", "Repeat"];
            setBlockShown(x.draft, "decision", mode !== "none");
          }),
      });
    }
  }
  if (brandKitTarget(state, actions)) out.push({ id: "phase6.brand", name: C.brandKit, hint: C.design, group: C.group, keywords: ["logo", "colour", "font", "signature"], run: () => void openBrandKit(state, actions) });
  if (state.selection?.type === "block")
    out.push({
      id: "phase6.block.settings",
      name: C.blockSettings,
      hint: C.design,
      group: C.group,
      run: () => {
        actions.openProperties();
        document.getElementById("rcs-props-scroll")?.scrollTo({ top: 0 });
      },
    });
  return out;
}
