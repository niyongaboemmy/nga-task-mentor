/**
 * Registers the guided steps and on-card editing (plan Phase 6) through the
 * shell's extension points. The shell's working defaults are registered
 * first (their own guard makes the shell's later call a no-op), so these
 * replace them by id whatever the import order:
 *
 *   steps     start · marks · design · publish
 *   panels    core.suggestions · core.block · core.column
 *   canvas    phase6.double-click (custom double click on blocks)
 *   commands  phase6.guide
 */
import { BLOCKS } from "../../../vendor/report-card-engine";
import type { BlockType } from "../../../vendor/report-card-engine";
import { registerDefaultSteps } from "../shell/defaultSteps";
import { registerDefaultPanels } from "../shell/defaultPanels";
import { registerDefaultCommands } from "../commands/defaultCommands";
import { registerStep } from "../shell/stepRegistry";
import { registerInspectorPanel } from "../shell/inspectorRegistry";
import { registerCanvasClickHandler } from "../shell/canvasRegistry";
import { registerCommands } from "../commands/registry";
import { doubleClickHandler } from "../canvas/doubleClick";
import { subjectWeightClickHandler } from "../canvas/subjectWeightUi";
import BlockSettingsPanel from "../inspector/BlockSettingsPanel";
import ColumnPanel, { columnHeader } from "../inspector/ColumnPanel";
import SuggestionsPanel from "../inspector/SuggestionsPanel";
import { INSPECTOR_STRINGS } from "../inspector/strings";
import StartStep from "./StartStep";
import MarksStep from "./MarksStep";
import DesignStep from "./DesignStep";
import PublishStep from "./PublishStep";
import { guideCommands } from "./commands";
import { GUIDE_STRINGS as G } from "./strings";

const BLOCK_GLOSSARY: Partial<Record<BlockType, string>> = { verification: "qr_verification", deliberation: "deliberation", results_table: "not_enrolled" };

let undo: (() => void) | null = null;

/** Register everything once; returns a function that removes it again (tests, hot reload). */
export function registerGuidedEditing(): () => void {
  if (undo) return undo;
  registerDefaultSteps();
  registerDefaultPanels();
  registerDefaultCommands();
  const off = [
    registerStep({ id: "start", order: 10, label: G.start.label, title: G.start.title, text: G.start.text, Body: StartStep }),
    registerStep({ id: "marks", order: 20, label: G.marks.label, title: G.marks.title, text: G.marks.text, Body: MarksStep, device: "print" }),
    registerStep({ id: "design", order: 30, label: G.design.label, title: G.design.title, text: G.design.text, Body: DesignStep, device: "print", glossary: "brand_scope" }),
    registerStep({
      id: "publish",
      order: 40,
      label: G.publish.label,
      title: G.publish.title,
      text: G.publish.text,
      Body: PublishStep,
      glossary: "version",
      primary: { label: G.publish.publishPrimary, run: (a) => a.openPublish() },
    }),
    registerInspectorPanel({ id: "core.suggestions", when: "none", order: 10, Component: SuggestionsPanel }),
    registerInspectorPanel({
      id: "core.block",
      when: "block",
      order: 90,
      header: (sel, st) => {
        const b = st.doc?.draft.layout.blocks.find((z) => z.id === sel?.id);
        return b ? { eyebrow: INSPECTOR_STRINGS.block, title: BLOCKS[b.type] || b.type, text: INSPECTOR_STRINGS.blockHint, glossary: BLOCK_GLOSSARY[b.type] } : null;
      },
      Component: BlockSettingsPanel,
    }),
    registerInspectorPanel({ id: "core.column", when: "column", order: 10, header: columnHeader, Component: ColumnPanel }),
    registerCanvasClickHandler(doubleClickHandler),
    registerCanvasClickHandler(subjectWeightClickHandler),
    registerCommands("phase6.guide", guideCommands, 15),
  ];
  undo = () => {
    off.forEach((f) => f());
    undo = null;
  };
  return undo;
}
