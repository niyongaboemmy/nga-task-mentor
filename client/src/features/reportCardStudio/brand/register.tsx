/* eslint-disable react-refresh/only-export-components -- registrations, not components */
/**
 * Wires the brand kit into the Studio through the platform registries only:
 *  - Design step section "brand.kit" (BrandPanel) via the design-section registry;
 *  - properties panels: "core.line" (replaces the shell's line panel) and
 *    "brand.qr" (the QR verification block);
 *  - canvas click handlers: images open the Image Studio (an empty slot the
 *    upload picker), lines open the
 *    rail's Lines fold;
 *  - ⌘K commands.
 * registerBrandKit() is idempotent and returns a function that removes all.
 */
import type { Theme } from "../../../vendor/report-card-engine";
import { registerCommands, type CommandContext, type StudioCommand } from "../commands/registry";
import { registerCanvasClickHandler } from "../shell/canvasRegistry";
import { inspectorRegistry, registerInspectorPanel, type InspectorPanel } from "../shell/inspectorRegistry";
import type { StudioState } from "../store/studioSlice";
import BrandPanel from "./BrandPanel";
import BrandStyles from "./BrandStyles";
import { brandUi } from "./brandUi";
import { attachDesignSections, registerDesignSection } from "./designSections";
import { BRAND_STRINGS as B } from "./strings";
import { assetRefIn, overrideCount, scopeTheme } from "./scope";
import LinePanel from "./lines/LinePanel";
import { LINE_DEFS, LINE_KEYS, isLineKey } from "./lines/lineDefs";
import { QrSettings } from "./qr/QrSettings";
import { assetName, isAssetKey, signatureRoles } from "./assets/assetKeys";
import { editOrPickAsset, pickAssetFile } from "./assets/uploads";

function QrPanel() {
  return (
    <>
      <BrandStyles />
      <QrSettings />
    </>
  );
}

const linePanel: InspectorPanel = {
  id: "core.line",
  when: "line",
  order: 10,
  header: (sel) => ({ eyebrow: B.lines.eyebrow, title: B.lines.names[sel?.id || ""] || B.lines.eyebrow, glossary: "brand_scope" }),
  Component: LinePanel,
};

const qrPanel: InspectorPanel = {
  id: "brand.qr",
  when: "block",
  order: 10,
  match: (sel, st) => st.doc?.draft.layout.blocks.find((b) => b.id === sel?.id)?.type === "verification",
  header: () => ({ eyebrow: B.qr.eyebrow, title: B.qr.title, text: B.qr.requiredText, glossary: "qr_verification" }),
  Component: QrPanel,
};

const editingCanvas = (s: StudioState) => s.view.mode === "edit" && s.view.device === "print" && !s.readOnly;

/** Keep our line panel in place even if the shell's defaults register after us. */
function keepLinePanel(): () => void {
  let scheduled = false;
  const check = () => {
    scheduled = false;
    if (inspectorRegistry.get(linePanel.id) !== linePanel) inspectorRegistry.register(linePanel);
  };
  check();
  return inspectorRegistry.subscribe(() => {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(check);
  });
}

function brandCommands({ state, actions }: CommandContext): StudioCommand[] {
  const doc = state.doc;
  if (!doc) return [];
  const group = B.commands.group;
  const C = B.commands;
  const ro = state.readOnly;
  const deps = { actions, scope: state.scope, readOnly: ro };
  const out: StudioCommand[] = [
    { id: "brand.scope.school", name: C.scopeSchool, group, disabled: state.scope === "school", keywords: ["brand", "school"], run: () => actions.setScope("school") },
    { id: "brand.scope.card", name: C.scopeCard, group, disabled: state.scope === "card", keywords: ["brand", "card", "override"], run: () => actions.setScope("card") },
    {
      id: "brand.follow",
      name: C.follow,
      group,
      disabled: ro || overrideCount(doc) === 0,
      keywords: ["brand", "reset", "school"],
      run: () => {
        actions.edit(B.scope.followed, (d) => {
          delete d.draft.layout.theme;
        });
      },
    },
  ];
  const assetKeys = ["logo", "accreditation_logo", ...signatureRoles(doc.draft, doc.brand, doc.draft.layout.theme).map((r) => `signature:${r}`), "stamp"];
  for (const k of assetKeys)
    out.push({ id: `brand.upload.${k}`, name: C.upload(assetName(k)), group, disabled: ro, keywords: ["image", "upload", "logo", "signature", "stamp"], run: () => pickAssetFile(k, deps) });

  const qr = doc.draft.layout.blocks.find((b) => b.type === "verification");
  if (qr && !qr.hidden)
    out.push({
      id: "brand.qr",
      name: C.qr,
      group,
      keywords: ["qr", "verification", "code"],
      run: () => {
        actions.select({ type: "block", id: qr.id });
        actions.openProperties();
      },
    });
  else
    out.push({
      id: "brand.qr.add",
      name: C.addQr,
      group,
      disabled: ro,
      keywords: ["qr", "verification"],
      run: () => {
        if (qr)
          actions.edit(B.qr.added, (d) => {
            const x = d.draft.layout.blocks.find((z) => z.id === qr.id);
            if (x) delete x.hidden;
          });
        else actions.applyFix({ id: "add_verification", label: B.qr.added });
      },
    });

  out.push(
    { id: "brand.phone.dark", name: C.phoneDark, group, keywords: ["phone", "dark"], run: () => (brandUi.setPhone("dark"), brandUi.setFold("phone", true)) },
    { id: "brand.phone.light", name: C.phoneLight, group, keywords: ["phone", "light"], run: () => (brandUi.setPhone("light"), brandUi.setFold("phone", true)) },
  );

  const th = scopeTheme(doc, state.scope) as Partial<Theme> & Record<string, unknown>;
  for (const k of LINE_KEYS) {
    const name = B.lines.names[k];
    const w = LINE_DEFS[k].w;
    const hidden = th[w] === 0;
    out.push({
      id: `brand.line.${k}`,
      name: hidden ? C.showLine(name) : C.hideLine(name),
      group,
      disabled: ro,
      keywords: ["line", "border", "rule"],
      run: () => {
        actions.editTheme(hidden ? B.lines.shownDone : B.lines.hiddenDone, (t) => {
          if (hidden) delete (t as Record<string, unknown>)[w];
          else (t as Record<string, unknown>)[w] = 0;
        });
      },
    });
  }
  return out;
}

let active: (() => void) | null = null;

export function registerBrandKit(): () => void {
  if (active) return active;
  const offs = [
    registerDesignSection({ id: "brand.kit", order: 50, Component: BrandPanel }),
    attachDesignSections(),
    keepLinePanel(),
    registerInspectorPanel(qrPanel),
    registerCanvasClickHandler({
      id: "brand.asset",
      order: 10,
      handle: (hit, { actions, state, event }) => {
        if (hit.kind !== "asset" || !editingCanvas(state) || !isAssetKey(hit.asset)) return false;
        event.stopPropagation?.();
        if (hit.blockId) actions.select({ type: "block", id: hit.blockId });
        const doc = state.doc;
        const isSet = !!doc && !!(assetRefIn(doc.draft.layout.theme, hit.asset) ?? assetRefIn(doc.brand, hit.asset));
        editOrPickAsset(hit.asset, isSet, { actions, scope: state.scope, readOnly: state.readOnly });
        return true;
      },
    }),
    registerCanvasClickHandler({
      id: "brand.line",
      order: 10,
      handle: (hit, { state }) => {
        // Let the shell select the line and open properties; we only open the rail's Lines fold.
        if (hit.kind === "line" && editingCanvas(state) && isLineKey(hit.line)) brandUi.focusLine(hit.line);
        return false;
      },
    }),
    registerCommands("brand", brandCommands, 60),
  ];
  active = () => {
    offs.forEach((off) => off());
    active = null;
  };
  return active;
}
