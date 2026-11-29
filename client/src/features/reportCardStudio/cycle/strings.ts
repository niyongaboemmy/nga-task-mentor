/** User-facing strings of the cycle page's template chips (one module, for later translation). */
export const CYCLE_TEMPLATE_STRINGS = {
  label: "Card template",
  version: (name: string, v: number) => `${name} v${v}`,
  legacy: "School card (old settings)",
  none: "Old settings",
  year: (name: string, v: number) => `Year card: ${name} v${v}`,
  tipTermly: "The published template and version this class's term cards use.",
  tipLegacy: "This class still prints the card from the old report card settings.",
  tipYear: "The year (final-term) card uses a different template.",
  loading: "Loading the card template",
} as const;
