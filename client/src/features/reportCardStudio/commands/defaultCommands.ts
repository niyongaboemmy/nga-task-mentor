/**
 * The built-in palette commands (prototype commands()). Feature developers
 * add more with registerCommands(); a provider with the same id replaces one.
 */
import { BLOCKS, PRESETS, PRESET_KEYS, isShown, presetDefinition, setBlockShown, toggleIn } from "../../../vendor/report-card-engine";
import type { BlockType } from "../../../vendor/report-card-engine";
import { registerCommands, type StudioCommand } from "./registry";
import { stepRegistry } from "../shell/stepRegistry";
import type { StudioDoc } from "../store/studioSlice";
import { COMMAND_STRINGS as C } from "./strings";

const STYLES: Record<string, [string, "serif" | "sans"]> = { classic: ["Classic", "serif"], modern: ["Modern", "sans"], compact: ["Compact", "sans"] };
let registered = false;

export function registerDefaultCommands(): void {
  if (registered) return;
  registered = true;

  registerCommands(
    "core.card",
    ({ state, actions }) => {
      const doc = state.doc;
      if (!doc || state.readOnly) return [];
      const d = doc.draft;
      const tb = d.layout.table;
      /** A show / hide command: `apply(doc, on)` turns the thing on or off. */
      const toggle = (id: string, name: string, on: boolean, apply: (x: StudioDoc, next: boolean) => void): StudioCommand => ({
        id,
        name: on ? C.hide(name) : C.show(name),
        hint: on ? C.onNow : C.offNow,
        group: C.groups.card,
        run: () => void actions.edit(on ? C.hidden(name) : C.shown(name), (x) => apply(x, !on)),
      });
      const cmds: StudioCommand[] = [
        toggle("position", C.position, tb.summary.includes("position"), (x, on) => {
          toggleIn(x.draft.layout.table.summary, "position", on);
          x.draft.calculation.rank.enabled = on;
        }),
        toggle("class_avg", C.classAverage, tb.period.includes("class_avg"), (x, on) => {
          const t = x.draft.layout.table;
          toggleIn(t.period, "class_avg", on);
          toggleIn(t.annual, "class_avg", on);
          if (t.period_annual) toggleIn(t.period_annual, "class_avg", on);
        }),
        toggle("comment", C.subjectComment, tb.trailing.includes("comment"), (x, on) => toggleIn(x.draft.layout.table.trailing, "comment", on, 0)),
        toggle("teacher", C.subjectTeacher, tb.trailing.includes("teacher"), (x, on) => toggleIn(x.draft.layout.table.trailing, "teacher", on)),
        toggle("conduct", C.conduct, tb.summary.includes("conduct"), (x, on) => toggleIn(x.draft.layout.table.summary, "conduct", on)),
        ...(["grading_scale", "key", "decision", "comments", "signatures", "attendance", "attributes", "next_term"] as BlockType[]).map((type) =>
          toggle(`block.${type}`, BLOCKS[type].toLowerCase(), isShown(d, type), (x, on) => setBlockShown(x.draft, type, on)),
        ),
        {
          id: "orientation",
          name: d.layout.page.orientation === "portrait" ? C.landscape : C.portrait,
          hint: C.page,
          group: C.groups.card,
          run: () =>
            void actions.edit(C.orientationChanged, (x) => {
              x.draft.layout.page.orientation = x.draft.layout.page.orientation === "portrait" ? "landscape" : "portrait";
            }),
        },
        ...Object.entries(STYLES).map(([k, [n, font]]) => ({
          id: `style.${k}`,
          name: C.style(n),
          hint: C.design,
          group: C.groups.card,
          run: () =>
            void actions.edit(C.style(n), (x) => {
              x.draft.layout.page.style = k as "classic" | "modern" | "compact";
              x.draft.layout.page.font = font;
            }),
        })),
        { id: "year.sum", name: C.yearSum, hint: C.marks, group: C.groups.marks, run: () => void actions.edit(C.yearChanged, (x) => (x.draft.calculation.annual.op = "sum_of_terms")) },
        { id: "year.mean", name: C.yearMean, hint: C.marks, group: C.groups.marks, run: () => void actions.edit(C.yearChanged, (x) => (x.draft.calculation.annual.op = "mean_of_terms")) },
        ...PRESET_KEYS.map((k) => ({
          id: `preset.${k}`,
          name: C.startFrom(PRESETS[k].name || k),
          hint: C.replaces,
          group: C.groups.marks,
          run: () =>
            void actions.edit(C.startedFrom(PRESETS[k].name || k), (x) => {
              x.draft = presetDefinition(k);
            }),
        })),
        ...(["sm", "md", "lg"] as const).map((k) => ({
          id: `qr.${k}`,
          name: C.qrSize(C.sizes[k]),
          hint: C.verification,
          group: C.groups.card,
          run: () =>
            void actions.edit(C.qrChanged, (x) => {
              const b = x.draft.layout.blocks.find((z) => z.type === "verification");
              if (b) b.size = k;
            }),
        })),
      ];
      return cmds;
    },
    10,
  );

  registerCommands(
    "core.view",
    ({ state, actions }) => [
      ...stepRegistry.list().map((s, i) => ({ id: `step.${s.id}`, name: C.goStep(i + 1, s.label), hint: C.guide, group: C.groups.view, run: () => actions.goStep(i + 1) })),
      { id: "mode.preview", name: C.previewMode, hint: "V", group: C.groups.view, run: () => actions.setMode("preview") },
      { id: "mode.edit", name: C.editMode, hint: "V", group: C.groups.view, run: () => actions.setMode("edit") },
      { id: "fs", name: C.fullScreen, hint: "F", group: C.groups.view, run: () => actions.openFullScreen(false) },
      { id: "fs.all", name: C.fullScreenAll, hint: C.classPack, group: C.groups.view, run: () => actions.openFullScreen(true) },
      { id: "device.phone", name: C.phonePreview, hint: C.view, group: C.groups.view, run: () => actions.setDevice("phone") },
      { id: "device.print", name: C.printPreview, hint: C.view, group: C.groups.view, run: () => actions.setDevice("print") },
      { id: "problems", name: state.view.problems ? C.hideProblems : C.showProblems, hint: C.check, group: C.groups.view, run: () => actions.toggleProblems() },
      { id: "keys", name: C.keyboardMap, hint: "?", group: C.groups.help, run: () => actions.openKeyboardMap() },
      { id: "publish", name: C.publish, hint: "", group: C.groups.publish, disabled: state.readOnly, run: () => actions.openPublish() },
      { id: "templates", name: C.templates, hint: C.manage, group: C.groups.publish, run: () => actions.goTemplates() },
    ],
    20,
  );
}
