import { describe, expect, it } from "vitest";
import { figuresOf, firstTerm, ordinal, subjectRows, termBadge, termsOf, waitingEntry, yearsOf } from "../components/ReportCard/mine/model";
import type { MyCardEntry } from "../services/myReportCardsApi";

const entry = (term: string, academic_year: string, over: Partial<MyCardEntry> = {}): MyCardEntry => ({ ...waitingEntry(term, academic_year), state: "open", code: null, can_download: true, report_card_id: 1, ...over });
const cards = [entry("Term 2", "2030-2031", { state: "blocked", code: "AUDIENCE_OFF" }), entry("Term 1", "2030-2031"), entry("Term 3", "2029-2030")];
const sub = (id: number, name: string, total: number | null, passed: boolean | null = total == null ? null : total >= 50) => ({ subject_id: id, name, teacher: null, total, grade: null, remark: null, passed });
const card = { pass_mark: 50, groups: [{ name: "Core", subjects: [sub(1, "Maths", 84), sub(2, "Physics", 43)] }, { name: "General", subjects: [sub(3, "Art", null), sub(4, "English", 91), sub(5, "History", 30)] }] };

describe("my report cards model", () => {
  it("lists the years with a card and the current one, newest first", () => {
    expect(yearsOf(cards, "2031-2032")).toEqual(["2031-2032", "2030-2031", "2029-2030"]);
    expect(yearsOf([], null)).toEqual([]);
  });

  it("lists a year's terms in order, with the current term even before it has a card", () => {
    const terms = termsOf(cards, "2030-2031", { term: "Term 3", year: "2030-2031" });
    expect(terms.map((t) => [t.term, t.state])).toEqual([["Term 1", "open"], ["Term 2", "blocked"], ["Term 3", "waiting"]]);
    expect(terms[2]).toMatchObject({ code: "NOT_PUBLISHED", report_card_id: null });
    // Another year gets no invented term.
    expect(termsOf(cards, "2029-2030", { term: "Term 3", year: "2030-2031" }).map((t) => t.term)).toEqual(["Term 3"]);
  });

  it("opens the current term when it can be read, else the latest readable one", () => {
    const terms = termsOf(cards, "2030-2031", { term: "Term 2", year: "2030-2031" });
    expect(firstTerm(terms, "Term 1")).toBe("Term 1");
    expect(firstTerm(terms, "Term 2")).toBe("Term 1");
    expect(firstTerm([entry("Term 1", "y", { state: "waiting" }), entry("Term 2", "y", { state: "blocked" })], "Term 1")).toBe("Term 1");
    expect(firstTerm([], "Term 1")).toBeNull();
  });

  it("orders subjects by the card or by mark, unmarked last", () => {
    expect(subjectRows(card, "card").map((s) => s.name)).toEqual(["Maths", "Physics", "Art", "English", "History"]);
    expect(subjectRows(card, "high").map((s) => s.name)).toEqual(["English", "Maths", "Physics", "History", "Art"]);
    expect(subjectRows(card, "low").map((s) => s.name)).toEqual(["History", "Physics", "Maths", "English", "Art"]);
    expect(subjectRows(card, "card")[3].group).toBe("General");
  });

  it("finds the best subject and the ones below the pass mark", () => {
    expect(figuresOf(card)).toMatchObject({ best: { name: "English" }, toImprove: { name: "History" }, failed: 2 });
    expect(figuresOf({ pass_mark: 50, groups: [] })).toEqual({ best: null, toImprove: null, failed: 0 });
  });

  it("words positions and term badges", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 103].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "103rd"]);
    expect(termBadge(entry("T", "y"))).toBe("Ready");
    expect(termBadge(entry("T", "y", { state: "blocked", code: "AUDIENCE_OFF" }))).toBe("Not released");
    expect(termBadge(entry("T", "y", { state: "blocked", code: "VIEW_HELD" }))).toBe("Restricted");
    expect(termBadge(entry("T", "y", { state: "blocked", code: "NO_CARD" }))).toBe("No card");
    expect(termBadge(waitingEntry("T", "y"))).toBe("Not ready yet");
  });
});
