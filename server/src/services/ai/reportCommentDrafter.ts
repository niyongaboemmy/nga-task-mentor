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

export function buildCommentPrompt(p: CommentInput & { tone: CommentTone }): string {
  const marked = p.subjects.filter((s) => typeof s.score === "number" && Number.isFinite(s.score));
  const results = marked.length
    ? marked
        .slice()
        .sort((a, b) => (b.score as number) - (a.score as number))
        .map((s) => `- ${s.name}: ${Math.round(s.score as number)}/100 (${band(s.score as number)})`)
        .join("\n")
    : "(no marks recorded yet: don't mention results or subjects)";
  const avg = marked.length ? Math.round(marked.reduce((a, s) => a + (s.score as number), 0) / marked.length) : null;
  const attrs = p.attributes.length ? p.attributes.map((a) => `- ${a.attribute_name}: ${a.rating}`).join("\n") : "(not rated)";
  return `You are the class teacher at a secondary school in Rwanda (Competence-Based Curriculum) writing the end-of-term report-card comment for one student.

TERM: ${p.term} ${p.academicYear}
SUBJECT RESULTS:
${results}${avg !== null ? `\nAVERAGE: ${avg}/100` : ""}
GENERAL ATTRIBUTES (rated by the teacher; scale Excellent > Very good > Good):
${attrs}
ATTENDANCE: ${p.attendance ?? "not recorded"}
${p.current?.trim() ? `\nTHE TEACHER'S DRAFT (improve it, keep its points):\n"""${p.current.trim().slice(0, 1000)}"""\n` : ""}
WRITE the comment:
- Tone: ${TONE_LINE[p.tone]}.
- VERY SHORT: ONE sentence, at most ${MAX_COMMENT_WORDS} words and ${MAX_COMMENT_CHARS - 10} characters (it must fit on two lines). This limit matters more than anything else, also when improving the teacher's draft.
- Name one real strength and the one most useful next step, based ONLY on the information above. Never invent events, behaviour or facts.
- Refer to the student as ${NAME_TOKEN}, once, at the start. "He/she" is NOT allowed: rephrase without pronouns.
- Match the praise to the word in brackets after the mark: "excels" or "outstanding" only for excellent, plainer words for good or fair.
- Mention at most two subjects. Do not list marks or the average. No generic filler like "keep it up" on its own.
- Simple, kind British English suitable for parents: no long words where a short one works.
- Example of the length: "${NAME_TOKEN} does very well in Mathematics and should now practise reading in English every day."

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
