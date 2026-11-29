/**
 * Data-entry model: columns, TSV, parsing, V22 checks, cell states,
 * completeness counts, the V23 gate and V24 duplicates.
 */
import { describe, expect, it } from "vitest";
import { buildColumns, canEdit, groupSpans, myColumns, schoolRequirements } from "../../features/reportCardDataEntry/model/columns";
import { parseTsv, toTsv } from "../../features/reportCardDataEntry/model/tsv";
import { checkValue, copyText, displayValue, duplicateCommentKeys, parseInput, recount, stateAfterEdit, totalsOf } from "../../features/reportCardDataEntry/model/values";
import { gateFailures, gateFailuresFromError, missingFor, summarize } from "../../features/reportCardDataEntry/model/gate";
import { toneFor } from "../../features/reportCardDataEntry/model/tone";
import { REQS, makeLearners, makeMatrix } from "./fixtures";

const cols = () => buildColumns(makeMatrix());
const col = (id: string) => cols().find((c) => c.id === id)!;

describe("columns", () => {
  it("one column per subject for per-subject items, grouped, school items left out", () => {
    const c = cols();
    expect(c.map((x) => x.id)).toEqual(["subject_comment:11", "subject_comment:12", "class_teacher_comment", "conduct", "decision", "field:clubs", "marks"]);
    expect(c[0]).toMatchObject({ short: "Mathematics", label: "Comment per subject: Mathematics", group: "comments", editor: "longtext" });
    expect(col("conduct").editor).toBe("select");
    expect(col("field:clubs").editor).toBe("number");
    expect(col("decision").editor).toBe("boolean");
    expect(col("marks").editor).toBe("readonly");
    expect(groupSpans(c)).toEqual([
      { group: "comments", span: 3 },
      { group: "conduct", span: 1 },
      { group: "decision", span: 1 },
      { group: "custom", span: 1 },
      { group: "synced", span: 1 },
    ]);
    expect(schoolRequirements(makeMatrix()).map((r) => r.key)).toEqual(["logo"]);
  });

  it("my columns = columns I can edit in at least one row", () => {
    const rows = makeLearners();
    const mine = myColumns(cols(), rows).map((c) => c.id);
    expect(mine).not.toContain("subject_comment:12"); // English belongs to another teacher
    expect(mine).not.toContain("marks");
    expect(mine).toContain("subject_comment:11");
    expect(canEdit(rows[0], col("marks"))).toBe(false);
  });
});

describe("TSV", () => {
  it("parses quoted cells with tabs, newlines and doubled quotes; drops the trailing empty row", () => {
    const text = 'a\t"b\tc"\r\n"line1\nline2"\t"say ""hi"""\n';
    expect(parseTsv(text)).toEqual([
      ["a", "b\tc"],
      ["line1\nline2", 'say "hi"'],
    ]);
  });

  it("round-trips through toTsv", () => {
    const rows = [["Good", "x\ty"], ['He said "ok"', "two\nlines"]];
    expect(parseTsv(toTsv(rows))).toEqual(rows);
  });

  it("empty cells keep their position", () => {
    expect(parseTsv("a\t\tc\n\tb\t")).toEqual([
      ["a", "", "c"],
      ["", "b", ""],
    ]);
    expect(parseTsv("")).toEqual([]);
  });
});

describe("parsing and V22", () => {
  it("numbers accept a decimal comma; select is case-insensitive; booleans accept yes/no/oui/non", () => {
    expect(parseInput(col("field:clubs"), " 4,5 ")).toEqual({ ok: true, value: 4.5 });
    expect(parseInput(col("field:clubs"), "four").ok).toBe(false);
    expect(parseInput(col("conduct"), "very GOOD")).toEqual({ ok: true, value: "Very good" });
    expect(parseInput(col("conduct"), "Superb").ok).toBe(false);
    expect(parseInput(col("decision"), "oui")).toEqual({ ok: true, value: true });
    expect(parseInput(col("decision"), "N")).toEqual({ ok: true, value: false });
    expect(parseInput(col("decision"), "maybe").ok).toBe(false);
    expect(parseInput(col("marks"), "5").ok).toBe(false);
    expect(parseInput(col("conduct"), "   ")).toEqual({ ok: true, value: null });
  });

  it("dates: ISO or day/month/year", () => {
    const date = { ...col("field:clubs"), editor: "date" as const, requirement: { ...REQS[3], validation: { type: "date" as const } } };
    expect(parseInput(date, "2026-12-05")).toEqual({ ok: true, value: "2026-12-05" });
    expect(parseInput(date, "5/12/2026")).toEqual({ ok: true, value: "2026-12-05" });
    expect(parseInput(date, "next week").ok).toBe(false);
  });

  it("checkValue: min / max / step, text length and options; empty clears", () => {
    expect(checkValue(col("field:clubs"), 41)).toBe("At most 40.");
    expect(checkValue(col("field:clubs"), -1)).toBe("At least 0.");
    expect(checkValue(col("field:clubs"), 2.5)).toBe("Use steps of 1.");
    expect(checkValue(col("field:clubs"), 12)).toBeNull();
    expect(checkValue(col("subject_comment:11"), "ok")).toBe("At least 3 characters.");
    expect(checkValue(col("subject_comment:11"), "x".repeat(201))).toBe("At most 200 characters.");
    expect(checkValue(col("subject_comment:11"), "Great {{name")).toBe("A {{token}} is not closed.");
    expect(checkValue(col("conduct"), "Superb")).toBe("Pick one of the options.");
    expect(checkValue(col("conduct"), null)).toBeNull();
    expect(checkValue(col("conduct"), "")).toBeNull();
  });

  it("stateAfterEdit mirrors the server: complete / missing / optional / invalid / waived", () => {
    const row = makeLearners()[1];
    const c = row.cells.conduct;
    expect(stateAfterEdit(col("conduct"), c, "Good")).toBe("complete");
    expect(stateAfterEdit(col("conduct"), c, "")).toBe("missing");
    expect(stateAfterEdit(col("field:clubs"), row.cells["field:clubs"], null)).toBe("optional");
    expect(stateAfterEdit(col("conduct"), c, "Superb")).toBe("invalid");
    expect(stateAfterEdit(col("conduct"), { ...c, waiver: { id: 1, reason: "Joined late", by: 5, at: "" } }, "")).toBe("waived");
  });

  it("display and copy text", () => {
    const row = makeLearners()[0];
    expect(displayValue(col("decision"), row.cells.decision)).toBe("Yes");
    expect(copyText(col("decision"), row.cells.decision)).toBe("Yes");
    expect(displayValue(col("marks"), row.cells.marks)).toBe("All entered");
    expect(copyText(col("conduct"), row.cells.conduct)).toBe("Good");
  });
});

describe("completeness counts", () => {
  it("recount counts required learner items; synced and waived count as complete", () => {
    const [amani, teta, gisa] = makeLearners();
    // Amani: 2 comments (1 missing: English), class comment, conduct, decision, marks(synced) → 6 required, 5 complete
    expect([amani.required, amani.complete, amani.missing]).toEqual([6, 5, 1]);
    expect([teta.required, teta.complete, teta.missing]).toEqual([6, 2, 4]);
    expect(gisa.missing).toBe(4);
    const waived = recount({ ...teta, cells: { ...teta.cells, decision: { ...teta.cells.decision, state: "waived" } } }, REQS);
    expect(waived.complete).toBe(3);
    const t = totalsOf([amani, teta, gisa]);
    expect(t).toEqual({ learners: 3, required: 18, complete: 9, missing: 9, ready: 0, pct: 50 });
    expect(totalsOf([]).pct).toBe(100);
  });

  it("tone: blue when done, amber when missing, red near the deadline", () => {
    expect(toneFor(0, "red")).toBe("done");
    expect(toneFor(2, "none")).toBe("amber");
    expect(toneFor(2, "red")).toBe("red");
    expect(toneFor(2, "overdue")).toBe("red");
  });
});

describe("V23 gate and V24 duplicates", () => {
  it("approve counts head-teacher items, review does not; marks are left to the workflow", () => {
    const teta = makeLearners()[1];
    const approve = missingFor(teta, REQS, "approve").map((m) => m.key).sort();
    const review = missingFor(teta, REQS, "review").map((m) => m.key).sort();
    expect(approve).toEqual(["class_teacher_comment", "decision", "subject_comment:11", "subject_comment:12"]);
    expect(review).toEqual(["class_teacher_comment", "subject_comment:11", "subject_comment:12"]);
  });

  it("summarize groups by requirement with the learner count", () => {
    const f = gateFailures(makeLearners(), REQS, "approve");
    const s = summarize(f, REQS);
    expect(s[0]).toMatchObject({ requirement: "subject_comment", count: 4, learners: 3, label: "Comment per subject" });
    expect(gateFailuresFromError({ cards: [{ report_card_id: 1, student_id: 2, missing: [] }, null, { nope: 1 }] })).toHaveLength(1);
    expect(gateFailuresFromError({})).toBeNull();
  });

  it("duplicate subject comments are flagged for both learners, ignoring case and spaces", () => {
    const rows = makeLearners();
    rows[2].cells["subject_comment:11"].value = "  works HARD in   class. ";
    const d = duplicateCommentKeys(rows, cols());
    expect([...d].sort()).toEqual(["101|subject_comment:11", "103|subject_comment:11"]);
  });
});
