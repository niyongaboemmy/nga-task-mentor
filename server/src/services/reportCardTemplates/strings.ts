/**
 * Every user-facing string of the Report Card Studio API, in one place so it
 * can be translated later (decision 7: English only for now). Messages name
 * the result in active voice and never apologise.
 */

export const STUDIO_MESSAGES = {
  featureDisabled: "Report Card Studio is not turned on for this school.",
  templateNotFound: "Template",
  versionNotFound: "Version",
  assetNotFound: "Image",
  nameTaken: (name: string) => `A template named "${name}" already exists. Pick another name.`,
  nameLength: "Template names are 3 to 120 characters.",
  unknownSource: "Start from a preset (preset:normal, preset:tvet, preset:cambridge), a blank card (blank), a library card (library:<id>) or an existing template (template:<id>).",
  invalidDefinition: "The template has problems that must be fixed first.",
  invalidPatch: "The change could not be applied to the draft.",
  etagRequired: "Send the draft's etag in If-Match so nobody's changes are overwritten.",
  conflict: "Someone else changed this template since you opened it.",
  brandConflict: "Someone else changed the brand kit since you opened it.",
  blockers: (n: number) => `${n} problem${n === 1 ? "" : "s"} must be fixed before publishing.`,
  noDraft: "There is nothing to publish: the draft is empty.",
  noBinding: "Choose where the template is used (school, programme, grade or class) before publishing.",
  archived: "This template is archived. Unarchive it first.",
  inUseByOpenCycle: (n: number) => `${n} open report cycle${n === 1 ? " uses" : "s use"} this template. Move those classes to another template first.`,
  scopeUnknown: (scope: string) => `"${scope}" is not a place a template can be used.`,
  scopeTaken: "Each school, programme, grade or class can use one template per card kind.",
  noClassData: "This class has no report cards for that term yet.",
  invalidTheme: "Some brand settings are out of range.",
  unsupportedType: "Upload a PNG, JPEG, WebP or SVG image.",
  tooLarge: (mb: number) => `Images can be at most ${mb} MB.`,
  tooWide: (px: number) => `Images can be at most ${px} pixels wide or tall. Resize it and upload again.`,
  unsafeSvg: "This SVG contains scripts, event handlers or external links, which are not allowed on a report card.",
  uploadFailed: "The image could not be stored. Try again in a moment.",
  assetInUse: (versions: string) => `This image is used by live template ${versions}. Replace it there first.`,
  badSignature: "This image link has expired. Reload the page.",
  verifyNotFound: "No report card matches this code.",
  rateLimited: "Too many requests. Wait a little and try again.",
  pdfBlocked: "Fix the problems marked as blockers before exporting a PDF.",
  pdfNoLearners: "This class has no learners with report cards for that term yet.",
  pdfFailed: "The PDF could not be finished. Try again in a moment.",
} as const;

export const INPUT_MESSAGES = {
  cycleNotFound: "Report cycle",
  cardNotFound: "Report card",
  notRequired: (key: string) => `"${key}" is not something this card asks for.`,
  invalidValues: (n: number) => `${n} value${n === 1 ? " was" : "s were"} not saved.`,
  cardLocked: "This report card is past draft and can't be changed. Reopen it to draft first.",
  notYourItem: "You can't enter this item for this learner.",
  missingRequired: (n: number) => `${n} required item${n === 1 ? " is" : "s are"} still missing.`,
  waiverReason: "Give a reason of 3 to 240 characters for the waiver.",
  waiverNotMissing: "That item is not missing, so there is nothing to waive.",
  waiverOptional: "Optional items never block approval, so they need no waiver.",
  importNoRows: "The file has no learner rows.",
  importBadFile: "Upload the .xlsx file downloaded from this page.",
  aiNothingToDraft: "Choose empty comment cells to draft.",
  aiUnavailable: "The AI service is unavailable right now. Write the comments yourself or try again later.",
  duplicateComment: "The same comment is used for another learner in this subject.",
  preferredNameFallback: "No preferred name in MIS: the first name is used.",
  attendanceNotSynced: "Attendance has not been synced this term.",
} as const;

export const LIBRARY_MESSAGES = {
  itemNotFound: "Library card",
  forbidden: "Only the main school's library managers can change the starting library.",
  notPublished: "Publish this template first: the library copies its live version.",
  invalid: "This template has problems that must be fixed before it can go in the library.",
} as const;

export const REFERENCE_MESSAGES = {
  unsupportedType: "Upload a PNG, JPEG or WebP image, or a PDF.",
  tooLarge: (mb: number) => `Reference examples can be at most ${mb} MB.`,
  required: "Choose a picture or PDF of the card to upload.",
  notFound: "Reference example",
  none: "Upload a reference example first.",
  aiOff: "AI is turned off for you or for this school, so the example can't be read automatically. Compare it with the card yourself.",
  noVisionProvider: "No AI service that reads pictures is set up for this school. Ask your administrator to add a Gemini or OpenAI key.",
  needsImage: "The AI reads pictures only. Upload a PNG or JPEG of the card, or a screenshot of the PDF's first page.",
  aiFailed: "The AI could not read the example. Try again in a moment.",
  noVisionProviderBuild: "No AI service that reads pictures is set up for this school. Ask your administrator to add a Gemini, OpenAI, OpenRouter, GLM or Groq key.",
  buildAllFailed: "None of the AI services could read your example just now. Your card is unchanged: try again in a moment, or set it up step by step.",
  buildCancelled: "The build was cancelled. Your card is unchanged.",
  stage: {
    reading: "Reading your card",
    provider: (label: string) => `Trying ${label}`,
    repair: (label: string) => `Asking ${label} to fix its answer`,
    building: "Building the table",
    saving: "Saving",
    done: "Built from your example",
  },
} as const;

export const NOTIFY_MESSAGES = {
  published: (name: string, v: number) => ({ title: `${name} v${v} is live`, message: `New report card drafts use ${name} v${v}.` }),
  restored: (name: string, v: number) => ({ title: `${name}: v${v} restored to the draft`, message: "The draft now holds an earlier version. Publish it to make it live." }),
  archived: (name: string) => ({ title: `${name} archived`, message: "Its versions are kept; it is no longer used by any class." }),
  assetChanged: (kind: string, by: string) => ({ title: `${kind} changed`, message: `${by} changed the ${kind.toLowerCase()} on report cards.` }),
  bindingMoved: (programme: string, name: string) => ({ title: `${programme} now uses ${name}`, message: `Report cards for ${programme} use the ${name} template from now on.` }),
  staleDraft: (name: string) => ({ title: `Edits to ${name} aren't live`, message: "The draft has unpublished edits from more than 14 days ago." }),
  missing: (cls: string, n: number, due: string | null) => ({
    title: `${cls}: ${n} item${n === 1 ? "" : "s"} to complete${due ? ` by ${due}` : ""}`,
    message: "Open the data to complete grid to finish them.",
  }),
  escalation: (cls: string, n: number) => ({ title: `${cls}: ${n} required item${n === 1 ? "" : "s"} still missing`, message: "The deadline is less than 48 hours away." }),
  ready: (cls: string) => ({ title: `${cls} is ready to submit`, message: "All required report card data is complete." }),
  importDone: (changed: number, failed: number) => ({ title: "Import finished", message: `${changed} value${changed === 1 ? "" : "s"} changed, ${failed} failed.` }),
  /** "Year 2 A: 18 comments to write by Fri" (each person's own items). */
  myItems: (cls: string, items: string, due: string | null) => ({
    title: `${cls}: ${items} to write${due ? ` by ${due}` : ""}`,
    message: "Open the data to complete grid to finish them.",
  }),
  requirementsAdded: (cls: string, items: string, due: string | null, template: string) => ({
    title: `${cls}: ${items} to write${due ? ` by ${due}` : ""}`,
    message: `${template} now asks for more on the report card.`,
  }),
  staleDraftHub: (name: string) => `Publish or discard the edits to ${name}`,
  digest: (escalations: number, publishes: number) => ({
    title: "Report cards today",
    message: [
      escalations ? `${escalations} class${escalations === 1 ? "" : "es"} with required items missing and the deadline within 48 hours` : null,
      publishes ? `${publishes} template${publishes === 1 ? "" : "s"} published in the last day` : null,
    ]
      .filter(Boolean)
      .join("; ") + ".",
  }),
} as const;

/** Item nouns for "18 comments and 2 decisions" (requirement kind -> singular, plural). */
export const ITEM_NOUNS: Record<string, [string, string]> = {
  subject_comment: ["comment", "comments"],
  term_comment: ["class teacher comment", "class teacher comments"],
  class_teacher_comment: ["class teacher comment", "class teacher comments"],
  head_teacher_comment: ["head teacher comment", "head teacher comments"],
  conduct: ["conduct mark", "conduct marks"],
  decision: ["decision", "decisions"],
  custom_field: ["field", "fields"],
  attributes: ["attribute rating", "attribute ratings"],
};

/** "18 comments and 2 decisions" (largest first, at most three kinds named). */
export function describeItems(kinds: Map<string, number>): string {
  const merged = new Map<string, number>();
  for (const [kind, n] of kinds) {
    const noun = (ITEM_NOUNS[kind] ?? ["item", "items"]).join("|");
    merged.set(noun, (merged.get(noun) ?? 0) + n);
  }
  const parts = [...merged.entries()].sort((a, b) => b[1] - a[1]);
  const named = parts.slice(0, 3).map(([noun, n]) => {
    const [one, many] = noun.split("|");
    return `${n} ${n === 1 ? one : many}`;
  });
  const rest = parts.slice(3).reduce((a, [, n]) => a + n, 0);
  if (rest) named.push(`${rest} other item${rest === 1 ? "" : "s"}`);
  return named.length <= 1 ? (named[0] ?? "0 items") : `${named.slice(0, -1).join(", ")} and ${named[named.length - 1]}`;
}

export const ASSET_KIND_LABEL: Record<string, string> = {
  logo: "School logo",
  accreditation_logo: "Accreditation logo",
  signature: "Signature",
  stamp: "School stamp",
  reference: "Reference example",
};
