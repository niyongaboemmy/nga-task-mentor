import { generateStructuredContent, JSONSchema } from "../aiProviders";
import type { AiAnswer, PersonalAiCall } from "../myAiGateway";
import { preferredOrder } from "../aiProviders/registry";
import { isAiDisabledError } from "../aiPolicy";
import { isHandoffSignal } from "../aiHandoff";

/**
 * AI draft of a class teacher's report-card comment for one student, from the
 * term's subject results, the general attributes the teacher rated and
 * attendance. The AI never sees the student's name: it writes [NAME], which
 * the teacher's screen fills in. Nothing is saved; the teacher edits the text
 * in the comment box and saves the card as usual.
 */

export const NAME_TOKEN = "[NAME]";
export const COMMENT_TONES = ["encouraging", "balanced", "concise"] as const;
export type CommentTone = (typeof COMMENT_TONES)[number];

export interface CommentInput {
  term: string;
  academicYear: string;
  /** Subject totals out of 100 (report-card scale); missing = no marks yet. */
  subjects: Array<{ name: string; score: number | null }>;
  /** The overall percentage printed on the card (weighted as the school sets); absent = the plain average. */
  overall?: number | null;
  /** The position in class printed on the card: `position` of `positionOf`. Null = not ranked. */
  position?: number | null;
  positionOf?: number | null;
  attributes: Array<{ attribute_name: string; rating: string }>;
  attendance?: "present" | "absent" | "late" | null;
  tone?: CommentTone;
  /** The teacher's current text, to improve rather than replace. */
  current?: string | null;
  provider?: string | null;
  /** My AI: the teacher asking (their own key may answer). */
  personal?: PersonalAiCall | null;
}

export interface CommentDraft {
  comment: string;
  provider_used: string;
  /** What answered (My AI). */
  ai?: AiAnswer;
}

/** Two lines in the comment box: what the AI is asked for, and the most that is accepted from it. */
export const MAX_COMMENT_WORDS = 20;
export const MAX_COMMENT_CHARS = 140;

const schema: JSONSchema = {
  type: "object",
  properties: {
    comment: { type: "string", description: `The comment: ONE short sentence, at most ${MAX_COMMENT_WORDS} words, using ${NAME_TOKEN} for the student's name` },
  },
  required: ["comment"],
};

const TONE_LINE: Record<CommentTone, string> = {
  encouraging: "warm and encouraging: one thing done well, then one clear target",
  balanced: "balanced: one strength, then the most important area to improve",
  concise: "plain and direct, as few words as possible",
};

/** Bands that match how teachers talk about report-card totals. Pure. */
export function band(score: number): string {
  if (score >= 80) return "excellent";
  if (score >= 70) return "very good";
  if (score >= 60) return "good";
  if (score >= 50) return "fair";
  return "needs support";
}

/** Where a position stands in the class, in words. Null when the student is not ranked. Pure. */
export function standing(position?: number | null, of?: number | null): string | null {
  if (!position || !of || position < 1 || of < 2 || position > of) return null;
  if (position === 1) return "first in the class";
  const share = position / of;
  if (share <= 0.25) return "among the top of the class";
  if (share <= 0.5) return "in the upper half of the class";
  if (share <= 0.75) return "in the lower half of the class";
  return "among the last in the class: needs close support";
}

const RESULT_WORDS: Record<string, string> = {
  excellent: "excellent results",
  "very good": "very good results",
  good: "good results",
  fair: "fair results",
  "needs support": "results that need more work",
};

/**
 * How the comment opens: the overall result in words, with the standing for
 * the top quarter of the class only (parents of the others are never told a
 * low position in the comment). Pure.
 */
export function opening(overall: number, position?: number | null, of?: number | null): string {
  const results = RESULT_WORDS[band(overall)];
  const place = standing(position, of);
  const top = place === "first in the class" || place === "among the top of the class";
  return top ? `${NAME_TOKEN} is ${place} with ${results}` : `${NAME_TOKEN} has ${results}`;
}

export function buildCommentPrompt(p: CommentInput & { tone: CommentTone }): string {
  const marked = p.subjects.filter((s) => typeof s.score === "number" && Number.isFinite(s.score));
  const results = marked.length
    ? marked
        .slice()
        .sort((a, b) => (b.score as number) - (a.score as number))
        .map((s) => `- ${s.name}: ${Math.round(s.score as number)}/100 (${band(s.score as number)})`)
        .join("\n")
    : "(no marks recorded yet: don't mention results or subjects)";
  const mean = marked.length ? marked.reduce((a, s) => a + (s.score as number), 0) / marked.length : null;
  const overall = marked.length && typeof p.overall === "number" && Number.isFinite(p.overall) ? p.overall : mean;
  const place = marked.length ? standing(p.position, p.positionOf) : null;
  const attrs = p.attributes.length ? p.attributes.map((a) => `- ${a.attribute_name}: ${a.rating}`).join("\n") : "(not rated)";
  return `You are the class teacher at a secondary school in Rwanda (Competence-Based Curriculum) writing the end-of-term report-card comment for one student.

TERM: ${p.term} ${p.academicYear}
SUBJECT RESULTS:
${results}${overall !== null ? `\nOVERALL RESULT: ${Math.round(overall)}/100 (${band(overall)})` : ""}${place ? `\nPOSITION IN CLASS: ${p.position} of ${p.positionOf} (${place})` : ""}
GENERAL ATTRIBUTES (rated by the teacher; scale Excellent > Very good > Good):
${attrs}
ATTENDANCE: ${p.attendance ?? "not recorded"}
${p.current?.trim() ? `\nTHE TEACHER'S DRAFT (improve it, keep its points):\n"""${p.current.trim().slice(0, 1000)}"""\n` : ""}
WRITE the comment:
- Tone: ${TONE_LINE[p.tone]}.
- VERY SHORT: ONE sentence, at most ${MAX_COMMENT_WORDS} words and ${MAX_COMMENT_CHARS - 10} characters (it must fit on two lines). This limit matters more than anything else, also when improving the teacher's draft.
${overall !== null ? `- Base it on the marks${place ? " and the position in class" : ""}: open with how the term went overall, then the best mark as the strength and the lowest mark as the next step.
- Open with these words: "${opening(overall, p.position, p.positionOf)}". Say nothing else about the position and never compare with classmates.
` : ""}- Name one real strength and the one most useful next step, based ONLY on the information above. Never invent events, behaviour or facts.
- Refer to the student as ${NAME_TOKEN}, once, at the start. "He/she" is NOT allowed: rephrase without pronouns.
- Match the praise to the word in brackets after the mark: "excels" or "outstanding" only for excellent, plainer words for good or fair.
- Mention at most two subjects. Do not write any numbers: the marks and position are already on the card. No generic filler like "keep it up" on its own.
- Simple, kind British English suitable for parents: no long words where a short one works.
- Example of the length: "${overall !== null ? opening(overall, p.position, p.positionOf) : `${NAME_TOKEN} works with care`}, is strongest in ... and should now practise ... more."

Return JSON only.`;
}

/** Tidy the model's text and make sure the name token is used. Pure. */
export function cleanComment(text: string): string {
  let t = String(text || "").replace(/\s+/g, " ").trim();
  // Models sometimes write a bracketed variant.
  t = t.replace(/\[(student(?:'s)? name|name|student)\]|\{name\}|<name>/gi, NAME_TOKEN);
  return t.slice(0, 900);
}

/**
 * The whole sentences of a comment that fit on two lines. Null when even the
 * first sentence is too long: a sentence is never cut in the middle. Pure.
 */
export function shortComment(text: string): string | null {
  if (text.length <= MAX_COMMENT_CHARS) return text;
  let out = "";
  for (const sentence of text.split(/(?<=[.!?])\s+/)) {
    const next = out ? `${out} ${sentence}` : sentence;
    if (next.length > MAX_COMMENT_CHARS) break;
    out = next;
  }
  return out.length >= 20 ? out : null;
}

export async function draftComment(input: CommentInput): Promise<CommentDraft> {
  const tone: CommentTone = COMMENT_TONES.includes(input.tone as CommentTone) ? (input.tone as CommentTone) : "balanced";
  const hasSomething = input.subjects.some((s) => typeof s.score === "number") || input.attributes.length > 0 || !!input.current?.trim();
  if (!hasSomething) {
    throw Object.assign(new Error("Rate the general attributes first (or wait for subject marks): the AI needs something to go on."), { statusCode: 400 });
  }
  let data: { comment?: string };
  let providerUsed: string;
  let ai: AiAnswer | undefined;
  try {
    ({ data, providerUsed, ai } = await generateStructuredContent<{ comment?: string }>(
      { schemaName: "report_comment", schema, prompt: buildCommentPrompt({ ...input, tone }), maxOutputTokens: 600 },
      { providerOrder: preferredOrder(input.provider), personal: input.personal, pupilData: true },
    ));
  } catch (err: any) {
    if (isAiDisabledError(err) || isHandoffSignal(err)) throw err;
    throw Object.assign(new Error(err?.message || "The AI service is unavailable."), { statusCode: 503 });
  }
  const comment = cleanComment(data?.comment || "");
  if (comment.length < 20) {
    throw Object.assign(new Error("The AI didn't return a usable comment. Try again."), { statusCode: 502 });
  }
  const short = shortComment(comment);
  if (short) return { comment: short, provider_used: providerUsed, ai };
  // One sentence that runs on: ask once for a shorter one, else keep its text for the teacher to trim.
  try {
    const again = await generateStructuredContent<{ comment?: string }>(
      {
        schemaName: "report_comment",
        schema,
        prompt: `Shorten this report-card comment to ONE sentence of at most ${MAX_COMMENT_WORDS} words. Keep ${NAME_TOKEN}, one strength and one next step. Add nothing new.\n\n"""${comment}"""\n\nReturn JSON only.`,
        maxOutputTokens: 600,
      },
      { providerOrder: preferredOrder(input.provider), personal: input.personal, pupilData: true },
    );
    const shorter = shortComment(cleanComment(again.data?.comment || ""));
    if (shorter && shorter.length >= 20) return { comment: shorter, provider_used: again.providerUsed, ai: again.ai };
  } catch {
    // The first draft is still usable.
  }
  return { comment: comment.split(/(?<=[.!?])\s+/)[0], provider_used: providerUsed, ai };
}
