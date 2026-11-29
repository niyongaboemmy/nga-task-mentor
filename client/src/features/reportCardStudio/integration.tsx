/* eslint-disable react-refresh/only-export-components -- registrations, not components */
/**
 * Wires every Studio feature module into the shell, once (Phase 11):
 *
 *   Phase 6  guided steps, inspector panels, double click, ⌘K   (import "./steps")
 *   Phase 7  brand kit, lines, images, QR, phone preview         (registerBrandKit)
 *   Phase 8  manager card actions / sections (also in the shell)  (registerManagerFeatures)
 *   Phase 10 help, tour, step tips, ⌘K help                       (registerStudioGuide)
 *
 * The publish commands need the store, so the shell calls
 * registerPublishFeatures(store) itself.
 *
 * Two Design-step section registries exist (Phase 6's in steps/, Phase 7's in
 * brand/). The Phase 6 Design step renders its own registry, where a section
 * with id "brand.kit" replaces its built-in colours group; so the brand kit
 * goes there, and Phase 7's step wrapper is told the step renders sections
 * itself (otherwise the brand kit would show twice).
 */
import "./steps";
import { BrandPanel, markRendersDesignSections, registerBrandKit } from "./brand";
import { BRAND_KIT_COMMAND_ID, BRAND_KIT_SECTION_ID, registerDesignSection } from "./steps";
import { registerCommands } from "./commands/registry";
import { stepRegistry } from "./shell/stepRegistry";
import { registerManagerFeatures } from "./manager";
import { registerStudioGuide } from "./guide";
import { PDF_EXPORT_STRINGS, runPdfExport } from "./pdf";
import { installStudioTelemetry } from "./telemetry";

export const BRAND_KIT_ANCHOR = "rcs-brand-kit";

/** User-facing strings of this module (kept together for translation). */
export const INTEGRATION_STRINGS = {
  openBrandKit: "Open the brand kit",
  brandGroup: "Brand",
} as const;

function BrandKitSection() {
  return (
    <div id={BRAND_KIT_ANCHOR} data-rcs-panel="brand.kit">
      <BrandPanel />
    </div>
  );
}

let done = false;

export function registerStudioIntegration(): void {
  if (done) return;
  done = true;
  installStudioTelemetry();
  const design = stepRegistry.get("design");
  if (design) markRendersDesignSections(design.Body);
  registerBrandKit();
  registerDesignSection({ id: BRAND_KIT_SECTION_ID, order: 50, Component: BrandKitSection });
  // "Open the brand kit" (Design step link, ⌘K): go to the Design step and scroll to the section.
  registerCommands(
    "integration.brand",
    ({ actions }) => [
      {
        id: BRAND_KIT_COMMAND_ID,
        name: INTEGRATION_STRINGS.openBrandKit,
        group: INTEGRATION_STRINGS.brandGroup,
        keywords: ["brand", "colours", "logo", "fonts"],
        run: () => {
          const i = stepRegistry.list().findIndex((s) => s.id === "design");
          if (i >= 0) actions.goStep(i + 1);
          actions.openGuide();
          setTimeout(() => {
            const el = document.getElementById(BRAND_KIT_ANCHOR);
            if (!el) return;
            el.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
            el.querySelector<HTMLElement>("button, input, select")?.focus({ preventScroll: true });
          }, 80);
        },
      },
    ],
    55,
  );
  // PDF export (plan §8.3): this card or the whole class, from ⌘K as well as the top bar.
  registerCommands(
    "integration.pdf",
    ({ state }) =>
      state.doc
        ? [
            { id: "pdf.card", name: PDF_EXPORT_STRINGS.cmdCard, group: PDF_EXPORT_STRINGS.group, keywords: ["pdf", "print", "download", "export"], run: () => void runPdfExport(() => state, "card") },
            { id: "pdf.class", name: PDF_EXPORT_STRINGS.cmdClass, group: PDF_EXPORT_STRINGS.group, keywords: ["pdf", "pack", "class", "download", "export"], run: () => void runPdfExport(() => state, "class") },
          ]
        : [],
    60,
  );
  registerManagerFeatures();
  registerStudioGuide();
}

registerStudioIntegration();
