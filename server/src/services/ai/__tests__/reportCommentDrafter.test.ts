jest.mock("../../aiProviders", () => ({ generateStructuredContent: jest.fn() }));
import { generateStructuredContent } from "../../aiProviders";
import { band, buildCommentPrompt, cleanComment, draftComment, MAX_COMMENT_CHARS, NAME_TOKEN, opening, shortComment, standing } from "../reportCommentDrafter";

const ai = generateStructuredContent as jest.Mock;
const input = {
  term: "Term 1",
  academicYear: "2026-2027",
  subjects: [{ name: "Mathematics", score: 82 }, { name: "English", score: 54 }, { name: "Biology", score: null }],
  attributes: [{ attribute_name: "Punctuality", rating: "Excellent" }],
  attendance: "present" as const,
};

describe("report comment drafter", () => {
  beforeEach(() => ai.mockReset());

  it("bands totals like teachers do", () => {
    expect([band(85), band(72), band(64), band(51), band(30)]).toEqual(["excellent", "very good", "good", "fair", "needs support"]);
  });

  it("builds a prompt with results (best first), ratings and the name token, no real name", () => {
    const p = buildCommentPrompt({ ...input, tone: "encouraging" });
    expect(p.indexOf("Mathematics: 82/100 (excellent)")).toBeLessThan(p.indexOf("English: 54/100 (fair)"));
    expect(p).not.toContain("Biology");
    expect(p).toContain("OVERALL RESULT: 68/100 (good)");
    expect(p).toContain("Punctuality: Excellent");
    expect(p).toContain(NAME_TOKEN);
    expect(buildCommentPrompt({ ...input, subjects: [], tone: "balanced" })).toContain("no marks recorded yet");
  });

  it("normalises name placeholders and whitespace", () => {
    expect(cleanComment("  {name} has   worked hard.\n[Student's name] should read more. ")).toBe("[NAME] has worked hard. [NAME] should read more.");
  });

  it("returns the cleaned comment and refuses when there is nothing to go on", async () => {
    ai.mockResolvedValue({ providerUsed: "glm", data: { comment: "[student name] shows real strength in Mathematics and should now practise English reading daily." } });
    const d = await draftComment(input);
    expect(d).toEqual({ comment: "[NAME] shows real strength in Mathematics and should now practise English reading daily.", provider_used: "glm" });
    ai.mockClear();
    await expect(draftComment({ ...input, subjects: [], attributes: [] })).rejects.toMatchObject({ statusCode: 400 });
    expect(ai).not.toHaveBeenCalled();
    ai.mockResolvedValue({ providerUsed: "glm", data: { comment: "Good." } });
    await expect(draftComment(input)).rejects.toMatchObject({ statusCode: 502 });
    ai.mockRejectedValue(new Error("busy"));
    await expect(draftComment(input)).rejects.toMatchObject({ statusCode: 503 });
  });

  it("asks for one short sentence in every tone", () => {
    for (const tone of ["encouraging", "balanced", "concise"] as const) {
      const p = buildCommentPrompt({ ...input, tone });
      expect(p).toContain("ONE sentence, at most 20 words");
      expect(p).not.toMatch(/2-4 sentences|two sentences/);
    }
  });

  it("keeps only the whole sentences that fit on two lines", async () => {
    const first = "[NAME] does very well in Mathematics and should now practise reading in English every day.";
    const long = `${first} ${"This further reflects a well-rounded academic profile and a strong commitment to learning. ".repeat(3)}`.trim();
    expect(shortComment(long)).toBe(first);
    ai.mockResolvedValue({ providerUsed: "glm", data: { comment: long } });
    expect((await draftComment(input)).comment).toBe(first);
    expect(ai).toHaveBeenCalledTimes(1);
  });

  it("asks once more when a single sentence runs on, and never cuts it in the middle", async () => {
    const runOn = `[NAME] shows strength in Mathematics, ${"which reflects a strong grasp of complex concepts, ".repeat(4)}and should read more.`;
    expect(shortComment(runOn)).toBeNull();
    ai.mockResolvedValueOnce({ providerUsed: "glm", data: { comment: runOn } }).mockResolvedValueOnce({ providerUsed: "glm", data: { comment: "[NAME] is strong in Mathematics and should read more." } });
    const d = await draftComment(input);
    expect(d.comment).toBe("[NAME] is strong in Mathematics and should read more.");
    expect(d.comment.length).toBeLessThanOrEqual(MAX_COMMENT_CHARS);
    ai.mockReset();
    ai.mockResolvedValueOnce({ providerUsed: "glm", data: { comment: runOn } }).mockRejectedValueOnce(new Error("busy"));
    expect((await draftComment(input)).comment).toBe(runOn);
  });

  it("bases the comment on the card's own overall result and position", () => {
    const p = buildCommentPrompt({ ...input, overall: 74.6, position: 2, positionOf: 18, tone: "balanced" });
    expect(p).toContain("OVERALL RESULT: 75/100 (very good)");
    expect(p).toContain("POSITION IN CLASS: 2 of 18 (among the top of the class)");
    expect(p).toContain("Base it on the marks and the position in class");
    expect(p).toContain('Open with these words: "[NAME] is among the top of the class with very good results"');
    // Not ranked: nothing about a position. No marks: neither a result nor a position.
    expect(buildCommentPrompt({ ...input, position: null, positionOf: null, tone: "balanced" })).not.toMatch(/POSITION IN CLASS|and the position in class/);
    expect(buildCommentPrompt({ ...input, subjects: [], overall: 0, position: 18, positionOf: 18, tone: "balanced" })).not.toMatch(/OVERALL RESULT|POSITION IN CLASS/);
  });

  it("opens with the standing for the top quarter only", () => {
    expect(opening(90, 1, 18)).toBe("[NAME] is first in the class with excellent results");
    expect(opening(71, 8, 18)).toBe("[NAME] has very good results");
    expect(opening(47, 18, 18)).toBe("[NAME] has results that need more work");
    expect(opening(64)).toBe("[NAME] has good results");
  });

  it("puts a position into words", () => {
    expect([standing(1, 18), standing(4, 18), standing(9, 18), standing(12, 18), standing(18, 18)]).toEqual([
      "first in the class", "among the top of the class", "in the upper half of the class", "in the lower half of the class", "among the last in the class: needs close support",
    ]);
    expect([standing(null, 18), standing(1, 1), standing(5, 3)]).toEqual([null, null, null]);
  });
});
