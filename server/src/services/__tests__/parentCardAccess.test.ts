import { decideParentLink, decideParentTerm, decideParentYear, linkTo, normalizeParentAccess, type ParentLink, type YearTerm } from "../parentCardAccess";
import { decideCardAccess, type AccessAction, type CardAccessFacts } from "../reportCardRelease";
import { DEFAULT_RELEASE_SETTINGS, type ReleaseSettings } from "../tenantSettings";

/**
 * A parent's access to a child's report cards: the whole matrix. The oracle in
 * each exhaustive block is written independently of the implementation, as the
 * plain list of conditions that must ALL hold, so a rule that slips shows up.
 */

const NOW = new Date("2026-12-20T10:00:00Z");
const link = (over: Partial<ParentLink> = {}): ParentLink => ({ student_id: 7, status: "ACTIVE", term_cards: true, year_card: true, valid_until: null, ...over });
const card = (over: Partial<CardAccessFacts> = {}): CardAccessFacts => ({ status: "published", view_hold: false, download_hold: false, print_hold: false, ...over });
const on: ReleaseSettings = { ...DEFAULT_RELEASE_SETTINGS };
const codeOf = (d: { allowed: boolean; code?: string }) => (d.allowed ? "OK" : d.code);

const BOOLS = [true, false];
const STATUSES = ["draft", "reviewed", "approved", "published"] as const;
const ACTIONS: AccessAction[] = ["view", "download", "print"];
const LINKS: Array<{ name: string; link: ParentLink | null; live: boolean }> = [
  { name: "none", link: null, live: false },
  { name: "ended", link: link({ status: "ENDED" }), live: false },
  { name: "expired yesterday", link: link({ valid_until: "2026-12-19" }), live: false },
  { name: "bad date", link: link({ valid_until: "soon" }), live: false },
  { name: "ends today", link: link({ valid_until: "2026-12-20" }), live: true },
  { name: "ends later", link: link({ valid_until: "2027-07-31" }), live: true },
  { name: "no end", link: link(), live: true },
];

describe("decideParentLink", () => {
  it("refuses without a link, and says why for each kind of dead link", () => {
    expect(codeOf(decideParentLink("term", null, NOW))).toBe("NO_LINK");
    expect(codeOf(decideParentLink("term", undefined, NOW))).toBe("NO_LINK");
    expect(codeOf(decideParentLink("term", link({ status: "ENDED" }), NOW))).toBe("LINK_ENDED");
    expect(codeOf(decideParentLink("year", link({ valid_until: "2026-12-19" }), NOW))).toBe("LINK_EXPIRED");
    expect(codeOf(decideParentLink("year", link({ valid_until: "garbage" }), NOW))).toBe("LINK_EXPIRED");
  });

  it("keeps the last day inclusive", () => {
    expect(codeOf(decideParentLink("term", link({ valid_until: "2026-12-20" }), new Date("2026-12-20T23:59:59Z")))).toBe("OK");
    expect(codeOf(decideParentLink("term", link({ valid_until: "2026-12-20" }), new Date("2026-12-21T00:00:00Z")))).toBe("LINK_EXPIRED");
  });

  it("keeps term cards and the year card apart", () => {
    const termOnly = link({ year_card: false });
    const yearOnly = link({ term_cards: false });
    expect(codeOf(decideParentLink("term", termOnly, NOW))).toBe("OK");
    expect(codeOf(decideParentLink("year", termOnly, NOW))).toBe("YEAR_NOT_INCLUDED");
    expect(codeOf(decideParentLink("year", yearOnly, NOW))).toBe("OK");
    expect(codeOf(decideParentLink("term", yearOnly, NOW))).toBe("TERM_NOT_INCLUDED");
    expect(codeOf(decideParentLink("term", link({ term_cards: false, year_card: false }), NOW))).toBe("TERM_NOT_INCLUDED");
  });

  it("does not read a truthy non-boolean as a yes", () => {
    expect(codeOf(decideParentLink("term", link({ term_cards: 1 as any }), NOW))).toBe("TERM_NOT_INCLUDED");
    expect(codeOf(decideParentLink("year", link({ year_card: "true" as any }), NOW))).toBe("YEAR_NOT_INCLUDED");
  });
});

describe("decideParentTerm: every combination", () => {
  let checked = 0;
  for (const l of LINKS)
    for (const termCards of BOOLS)
      for (const status of STATUSES)
        for (const audience of BOOLS)
         for (const students of BOOLS)
          for (const download of BOOLS)
            for (const viewHold of BOOLS)
              for (const downloadHold of BOOLS)
                for (const printHold of BOOLS)
                  for (const action of ACTIONS) {
                    const theLink = l.link ? { ...l.link, term_cards: termCards } : null;
                    const c = card({ status, view_hold: viewHold, download_hold: downloadHold, print_hold: printHold });
                    const s: ReleaseSettings = { ...on, audience_parent: audience, audience_student: students, student_download: download };
                    const want =
                      l.live && termCards && status === "published" && audience && students && !viewHold && (action === "view" || (download && !downloadHold && !printHold));
                    const got = decideParentTerm(action, theLink, c, s, NOW);
                    if (got.allowed !== want) {
                      throw new Error(`link=${l.name} termCards=${termCards} ${status} audience=${audience} students=${students} dl=${download} holds=${viewHold}/${downloadHold}/${printHold} ${action}: got ${codeOf(got)}`);
                    }
                    checked++;
                  }
  it(`matches the rule in all ${checked} cases`, () => expect(checked).toBe(7 * 2 * 4 * 2 * 2 * 2 * 2 * 2 * 2 * 3));

  it("never opens a card the students' switch alone allows", () => {
    const s: ReleaseSettings = { ...on, audience_student: true, audience_parent: false };
    expect(codeOf(decideParentTerm("view", link(), card(), s, NOW))).toBe("AUDIENCE_OFF");
    // ... and a card closed to students is closed to parents: they never see more than the learner.
    for (const action of ACTIONS) expect(codeOf(decideParentTerm(action, link(), card(), { ...on, audience_student: false }, NOW))).toBe("AUDIENCE_OFF");
  });

  it("checks the link before the card, so a stranger learns nothing about the card", () => {
    for (const status of STATUSES) expect(codeOf(decideParentTerm("view", null, card({ status }), on, NOW))).toBe("NO_LINK");
    expect(codeOf(decideParentTerm("view", null, null, null, NOW))).toBe("NO_LINK");
  });

  it("treats a missing card or missing settings as not published", () => {
    expect(codeOf(decideParentTerm("view", link(), null, on, NOW))).toBe("NOT_PUBLISHED");
    expect(codeOf(decideParentTerm("view", link(), card(), null, NOW))).toBe("NOT_PUBLISHED");
  });

  it("is never more generous than the card's own parent rule", () => {
    for (const status of STATUSES)
      for (const action of ACTIONS)
        for (const viewHold of BOOLS) {
          const c = card({ status, view_hold: viewHold });
          if (decideParentTerm(action, link(), c, on, NOW).allowed) expect(decideCardAccess(action, "parent", c, on).allowed).toBe(true);
        }
  });
});

describe("decideParentYear", () => {
  const term = (name: string, c: CardAccessFacts | null = card(), s: ReleaseSettings | null = on): YearTerm => ({ term: name, card: c, settings: c ? s : null });
  const three = (over: Partial<Record<1 | 2 | 3, YearTerm>> = {}) => [over[1] ?? term("Term 1"), over[2] ?? term("Term 2"), over[3] ?? term("Term 3")];

  it("opens when every term card is published and open to parents", () => {
    expect(codeOf(decideParentYear("view", link(), three(), NOW))).toBe("OK");
    expect(codeOf(decideParentYear("download", link(), three(), NOW))).toBe("OK");
  });

  it("is not ready while any term has no card or an unpublished one", () => {
    expect(codeOf(decideParentYear("view", link(), three({ 3: term("Term 3", null) }), NOW))).toBe("YEAR_NOT_READY");
    for (const status of ["draft", "reviewed", "approved"] as const) {
      expect(codeOf(decideParentYear("view", link(), three({ 2: term("Term 2", card({ status })) }), NOW))).toBe("YEAR_NOT_READY");
    }
    expect(codeOf(decideParentYear("view", link(), [], NOW))).toBe("YEAR_NOT_READY");
  });

  it("is blocked, with the reason, when one term is closed to parents", () => {
    expect(codeOf(decideParentYear("view", link(), three({ 1: term("Term 1", card(), { ...on, audience_parent: false }) }), NOW))).toBe("AUDIENCE_OFF");
    expect(codeOf(decideParentYear("view", link(), three({ 2: term("Term 2", card({ view_hold: true })) }), NOW))).toBe("VIEW_HELD");
  });

  it("needs the year card in the link, whatever the cards say", () => {
    expect(codeOf(decideParentYear("view", link({ year_card: false }), three(), NOW))).toBe("YEAR_NOT_INCLUDED");
    expect(codeOf(decideParentYear("view", null, three(), NOW))).toBe("NO_LINK");
    expect(codeOf(decideParentYear("view", link({ status: "ENDED" }), three(), NOW))).toBe("LINK_ENDED");
  });

  it("does not need term cards in the link", () => {
    expect(codeOf(decideParentYear("view", link({ term_cards: false }), three(), NOW))).toBe("OK");
  });

  it("refuses the download when any term refuses it, but still shows the year", () => {
    const heldDownload = three({ 2: term("Term 2", card({ download_hold: true })) });
    expect(codeOf(decideParentYear("view", link(), heldDownload, NOW))).toBe("OK");
    expect(codeOf(decideParentYear("download", link(), heldDownload, NOW))).toBe("DOWNLOAD_HELD");
    const off = three({ 3: term("Term 3", card(), { ...on, student_download: false }) });
    expect(codeOf(decideParentYear("download", link(), off, NOW))).toBe("DOWNLOAD_OFF");
    expect(codeOf(decideParentYear("download", link(), three({ 1: term("Term 1", card({ print_hold: true })) }), NOW))).toBe("PRINT_HELD");
  });

  it("matches the rule for every mix of three terms", () => {
    const kinds: Array<{ t: (n: string) => YearTerm; view: boolean; download: boolean }> = [
      { t: (n) => term(n), view: true, download: true },
      { t: (n) => term(n, null), view: false, download: false },
      { t: (n) => term(n, card({ status: "approved" })), view: false, download: false },
      { t: (n) => term(n, card(), { ...on, audience_parent: false }), view: false, download: false },
      { t: (n) => term(n, card({ view_hold: true })), view: false, download: false },
      { t: (n) => term(n, card({ download_hold: true })), view: true, download: false },
      { t: (n) => term(n, card(), { ...on, student_download: false }), view: true, download: false },
    ];
    let n = 0;
    for (const a of kinds)
      for (const b of kinds)
        for (const c of kinds)
          for (const yearCard of BOOLS) {
            const terms = [a.t("Term 1"), b.t("Term 2"), c.t("Term 3")];
            const l = link({ year_card: yearCard });
            expect(decideParentYear("view", l, terms, NOW).allowed).toBe(yearCard && a.view && b.view && c.view);
            expect(decideParentYear("download", l, terms, NOW).allowed).toBe(yearCard && a.download && b.download && c.download);
            n++;
          }
    expect(n).toBe(7 * 7 * 7 * 2);
  });
});

describe("what MIS says", () => {
  const raw = (over: any = {}) => ({ parent_id: 12, active: true, links: [{ student_id: 7, status: "ACTIVE", term_cards: true, year_card: false, valid_until: null }], years: [{ id: 3, name: "2026-2027", current: true, terms: ["Term 1", "Term 2"] }], ...over });

  it("keeps a well-formed answer", () => {
    const a = normalizeParentAccess(12, raw());
    expect(a.active).toBe(true);
    expect(linkTo(a, 7)).toEqual({ student_id: 7, status: "ACTIVE", term_cards: true, year_card: false, valid_until: null });
    expect(linkTo(a, 8)).toBeNull();
    expect(a.years[0].terms).toEqual(["Term 1", "Term 2"]);
  });

  it("gives nothing when the answer is about someone else", () => {
    expect(linkTo(normalizeParentAccess(13, raw()), 7)).toBeNull();
  });

  it("gives nothing when the parent's account is not active", () => {
    expect(linkTo(normalizeParentAccess(12, raw({ active: false })), 7)).toBeNull();
    expect(linkTo(normalizeParentAccess(12, raw({ active: "yes" })), 7)).toBeNull();
  });

  it("reads anything unclear as a no", () => {
    const a = normalizeParentAccess(12, raw({ links: [{ student_id: 7, status: "active", term_cards: 1, year_card: "true" }, { student_id: "x" }, null, { student_id: -3, status: "ACTIVE", term_cards: true }] }));
    expect(a.links).toEqual([{ student_id: 7, status: "ENDED", term_cards: false, year_card: false, valid_until: null }]);
    expect(normalizeParentAccess(12, null).links).toEqual([]);
    expect(normalizeParentAccess(12, {}).active).toBe(false);
  });

  it("keeps the first row when a learner is listed twice", () => {
    const a = normalizeParentAccess(12, raw({ links: [{ student_id: 7, status: "ENDED", term_cards: false, year_card: false }, { student_id: 7, status: "ACTIVE", term_cards: true, year_card: true }] }));
    expect(a.links).toHaveLength(1);
    expect(a.links[0].status).toBe("ENDED");
  });
});
