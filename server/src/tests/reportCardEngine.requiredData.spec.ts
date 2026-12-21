import { PRESETS, requirements } from "../vendor/report-card-engine";

// Owner rule (2026-12-21): only a missing comment holds a card back. The kinds the gate itself skips: marks and attendance.
describe("what a TVET card must have before it moves on", () => {
  const reqs = requirements((PRESETS as any).tvet, "termly");
  const get = (key: string) => reqs.find((r) => r.key === key)!;

  it("needs the class trainer's comment", () => {
    expect(get("term_comment").required).toBe(true);
  });

  it("asks for the conduct mark and the registration number without requiring them", () => {
    expect(get("conduct")).toMatchObject({ required: false, help: expect.stringMatching(/^Optional\./) });
    expect(get("registration").required).toBe(false);
  });

  it("requires nothing else per learner", () => {
    const skipped = new Set(["marks", "attendance"]);
    const perLearner = reqs.filter((r) => r.level.startsWith("learner") && r.required && !skipped.has(r.kind));
    expect(perLearner.map((r) => r.key)).toEqual(["term_comment"]);
  });
});
