/**
 * The Studio glossary (plan section 9): one place for the short explanations
 * behind every info icon, so wording stays consistent and can be translated.
 * `article` names the help article "Learn more" opens in the guide panel.
 */
export interface GlossaryEntry {
  /** The term as people read it. */
  term: string;
  /** One or two sentences. */
  text: string;
  /** Help article key (registered by the help centre, Phase 10). */
  article?: string;
}

export const GLOSSARY = {
  weighted_parts: {
    term: "Weighted parts",
    text: "Each part counts by its weight; parts without marks are left out, and the rest are rescaled.",
    article: "marks/term-mark",
  },
  module_weight: {
    term: "Module weight",
    text: "Each part is marked out of the module's weight (learning hours × 10); they count equally.",
    article: "marks/tvet-weights",
  },
  sum_of_terms: {
    term: "Add the terms up",
    text: "The terms are added up: 79 + 73 + 88 = 240 / 300. Terms a learner wasn't enrolled in are left out.",
    article: "marks/year",
  },
  mean_of_terms: { term: "Average of the terms", text: "The year is the average of the term percentages.", article: "marks/year" },
  weighted_terms: { term: "Weighted terms", text: "Later terms can count more, e.g. 30 / 30 / 40.", article: "marks/year" },
  pass_mark: {
    term: "Pass mark",
    text: "The lowest % that counts as a pass (letters) or as Competent (TVET), per module group.",
    article: "marks/grades",
  },
  pass_line: {
    term: "Pass line",
    text: "The lowest % that counts as a pass (letters) or as Competent (TVET), per module group.",
    article: "marks/grades",
  },
  competence: { term: "Competence", text: "C = Competent, NYC = Not Yet Competent.", article: "marks/grades" },
  class_average: {
    term: "Class average",
    text: "The mean % of the learners assessed in that subject; on the year card, the mean of their annual %.",
    article: "columns/class-average",
  },
  position: { term: "Position", text: "Rank on the overall average; equal averages share a place (1, 1, 3).", article: "columns/position" },
  overall_average: { term: "Overall average", text: "Every subject the same, or bigger modules count more.", article: "marks/overall" },
  not_enrolled: {
    term: "Not enrolled",
    text: 'The learner joined later; that term is shown as "Not enrolled" and left out of the year.',
    article: "table/not-enrolled",
  },
  totals_only: {
    term: "Totals only",
    text: "On the year card each term shows only its total and grade; term cards keep the parts.",
    article: "table/totals-only",
  },
  reads: { term: "Reads", text: "Which stored marks a part uses. Existing mappings are never rewritten.", article: "marks/components" },
  brand_scope: {
    term: "Brand scope",
    text: "Whole school changes every card; This card only overrides one template.",
    article: "design/brand-kit",
  },
  draft_live: {
    term: "Draft and live",
    text: "Draft edits are not live; families see the live version until you publish.",
    article: "publish/draft-live",
  },
  version: {
    term: "Version",
    text: "Each publish makes a new version. Approved cards keep the version they were approved with.",
    article: "publish/versions",
  },
  snapshot: {
    term: "Snapshot",
    text: "An approved card is frozen exactly as approved, including its numbers and design.",
    article: "publish/snapshots",
  },
  qr_verification: {
    term: "QR verification",
    text: 'Scanning opens the school\'s page for this exact card; a reopened card\'s old code says "replaced".',
    article: "design/qr",
  },
  problems: { term: "Problems", text: "Results not assessed yet and comments still drafted by AI.", article: "check/problems" },
  dry_run: {
    term: "Dry run",
    text: "We compute this class with the new and the live version and show what would change. Nothing is saved.",
    article: "publish/dry-run",
  },
  deliberation: { term: "Deliberation", text: "How modules are judged and the pass lines used.", article: "design/deliberation" },
  provisional: { term: "Provisional", text: "Shown on unapproved cards.", article: "publish/provisional" },
  binding: {
    term: "Where used",
    text: "The school, programmes, grades or classes whose cards use this template. A class uses the most specific one: class, then grade, then programme, then the school.",
    article: "publish/draft-live",
  },
  coverage: {
    term: "Coverage",
    text: "Which template each class's cards use today. Classes with none still print the card from the old settings.",
    article: "publish/draft-live",
  },
  requirement: {
    term: "Required items",
    text: "What teachers must enter before a card can be approved, worked out from what the card prints. An approver can waive one with a reason.",
    article: "data/requirements",
  },
  shared_library: {
    term: "Shared library",
    text: "Cards published for every school on Amashuri. Starting from one makes your own draft copy; logos and signatures are never copied between schools.",
  },
  reference_example: {
    term: "Example of your current card",
    text: "A photo, scan or PDF of the card the school uses today. It shows beside the new card so you can match it, and AI can suggest settings from it when the school allows AI.",
  },
  ai_build: {
    term: "Build from your example (AI)",
    text: "AI reads the example of your current card and sets up the whole template: page, header, learner details, columns, grades, comments and signatures. The result is a draft you check next to your example; nothing is published until you publish it.",
  },
} satisfies Record<string, GlossaryEntry>;

export type GlossaryKey = keyof typeof GLOSSARY;

export function glossaryEntry(key: string): GlossaryEntry | undefined {
  return (GLOSSARY as Record<string, GlossaryEntry>)[key];
}

export const GLOSSARY_KEYS = Object.keys(GLOSSARY) as GlossaryKey[];
