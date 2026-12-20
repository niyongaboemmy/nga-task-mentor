/**
 * Report Card Studio PDF: every preset (Normal, TVET, Cambridge) x termly /
 * annual x a learner with every term and a learner not enrolled in Term 1.
 *
 * The oracle is the engine ResultSet: each subject row of the printed table
 * must read exactly the engine's numbers (formatted with the template's own
 * formats), the summary rows the engine's overall %, and the QR must decode
 * to the card's verification link. Layout checks: orientation, the table
 * stays inside the right margin, labels / titles / bands / decision /
 * grading scale / key / signatures come from the template.
 *
 * No database. Run: cd server && TZ=UTC npx jest reportCardStudioPdf.spec
 */
import { BANDS, ROLE_LABELS, type PresetKey } from "../vendor/report-card-engine";
import { registerAssetBytesProvider, renderStudioCardPdf } from "../services/reportCardPdf";
import {
  SCHOOL,
  cleanTmp,
  computeCase,
  darkPixels,
  decodeQr,
  expectedOverall,
  expectedRow,
  findItem,
  norm,
  pdfLayout,
  pdfPagesText,
  periodColumns,
  presetCohort,
  rasterPage,
  rowItems,
  sampleLearners,
  studentOf,
  verificationFor,
  watermarksOf,
  type Case,
  type PageLayout,
} from "./reportCardStudioPdf.helpers";

jest.setTimeout(60_000);

beforeAll(() => registerAssetBytesProvider(undefined)); // no asset store in these tests
afterAll(() => cleanTmp());

const PRESETS: PresetKey[] = ["normal", "tvet", "cambridge"];
const VIEWS = [{ kind: "termly", term: 2 } as const, { kind: "annual" } as const];

interface Rendered {
  c: Case;
  id: number;
  pdf: Buffer;
  text: string[];
  layout: PageLayout[];
}

async function render(c: Case, id: number, issued = true): Promise<Rendered> {
  const pdf = await renderStudioCardPdf({ result: c.R, studentId: id, school: SCHOOL, verification: issued ? verificationFor(id) : null, issued });
  return { c, id, pdf, text: pdfPagesText(pdf), layout: pdfLayout(pdf) };
}

/** The table row of a subject: every item on the subject name's line. */
function subjectRow(page: PageLayout, name: string): string[] {
  const anchor = findItem(page, name);
  if (!anchor) throw new Error(`subject "${name}" not printed`);
  return rowItems(page, anchor).map((i) => norm(i.str));
}

/** True when `want` appears in `row` as a contiguous run. */
function containsRun(row: string[], want: string[]): boolean {
  const hay = ` ${row.join(" ")} `;
  return hay.includes(` ${want.join(" ")} `);
}

describe.each(PRESETS)("%s preset", (key) => {
  const { full, late } = sampleLearners(key);

  describe.each(VIEWS)("$kind card", (view) => {
    const cases: Record<string, Rendered> = {};
    beforeAll(async () => {
      const c = computeCase(key, view);
      cases.full = await render(c, full);
      cases.late = await render(c, late);
    });

    it.each(["full", "late"])("%s learner: one page, right orientation, PDF header", (who) => {
      const r = cases[who];
      expect(r.pdf.subarray(0, 5).toString()).toBe("%PDF-");
      expect(r.layout).toHaveLength(1);
      const p = r.layout[0];
      if (key === "cambridge") expect(p.width).toBeGreaterThan(p.height); // landscape
      else expect(p.height).toBeGreaterThan(p.width);
      expect(Math.round(Math.max(p.width, p.height))).toBe(842); // A4
    });

    it.each(["full", "late"])("%s learner: every subject row prints the engine's numbers", (who) => {
      const r = cases[who];
      const s = studentOf(r.c.R, r.id);
      for (const subj of r.c.data.subjects) {
        const row = subjectRow(r.layout[0], subj.name);
        const want = expectedRow(r.c, s, subj.code);
        expect(want.length).toBeGreaterThan(0);
        if (!containsRun(row, want)) throw new Error(`${key} ${view.kind} ${who} ${subj.code}: row [${row.join(" | ")}] does not contain [${want.join(" | ")}]`);
      }
    });

    it.each(["full", "late"])("%s learner: summary rows (overall %, totals, position) match the engine", (who) => {
      const r = cases[who];
      const { def, R } = r.c;
      const s = studentOf(R, r.id);
      const L = def.layout.labels;
      const overall = subjectRow(r.layout[0], L.overall!);
      expect(containsRun(overall, expectedOverall(r.c, s))).toBe(true);
      const periods: Array<number | "annual"> = [...R.periods.filter((t) => periodColumns(r.c, s, t) !== "not_enrolled"), ...(R.annual ? (["annual"] as const) : [])];
      if ((def.layout.table.summary || []).includes("totals")) {
        const row = subjectRow(r.layout[0], L.totals!);
        const sums = periods.map((k) => s.summary[k]!);
        if ((def.layout.table.leading || []).includes("weight")) {
          // Official layout: the maximum sits under the weight column, each block's total under its total column.
          const first = s.summary[R.annual ? "annual" : R.periods[0]];
          if (first) expect(row).toContain(String(Number(first.max.toFixed(2))));
          for (const sm of sums) expect(row).toContain(String(Number(sm.total.toFixed(2))));
        } else {
          const want = sums.map((sm) => `${Number(sm.total.toFixed(2))} / ${Number(sm.max.toFixed(2))}`);
          expect(containsRun(row, want)).toBe(true);
        }
      }
      if ((def.layout.table.summary || []).includes("position")) {
        const row = subjectRow(r.layout[0], L.position!);
        const want = periods.map((k) => `${R.positions[k]!.ranks[String(r.id)]} / ${R.positions[k]!.of}`);
        expect(containsRun(row, want)).toBe(true);
      }
    });

    it("prints the template's title, labels and group bands", () => {
      const r = cases.full;
      const { def, R } = r.c;
      const t = r.text[0];
      const title = def.layout.blocks.find((b) => b.type === "title")!;
      expect(t).toContain(String(R.annual ? title.annual : title.termly));
      const L = def.layout.labels;
      for (const k of ["subjects", "overall"] as const) expect(t).toContain(L[k]!);
      expect(t).toContain(L.total!);
      if (R.annual) expect(t).toContain(L.annual!);
      // Each group band is its own row, above its first subject and below the previous group.
      const page = r.layout[0];
      let lastY = -1;
      for (const g of def.structure.subject_groups) {
        const band = findItem(page, g.label);
        expect(band).toBeDefined();
        const first = r.c.data.subjects.find((x) => x.group === g.key)!;
        const subj = findItem(page, first.name)!;
        expect(band!.y).toBeLessThan(subj.y);
        expect(band!.y).toBeGreaterThan(lastY);
        expect(rowItems(page, band!)).toHaveLength(1);
        lastY = subj.y;
      }
      // The government header prints the school name in capitals.
      expect(t.toUpperCase()).toContain(SCHOOL.name.toUpperCase());
      expect(t).toContain(r.c.data.class_name!);
    });

    it("prints a collapsed \"Not enrolled\" column only for the learner who joined in Term 2", () => {
      const notEnrolled = /Not enrolled/;
      if (view.kind === "annual") {
        expect(cases.late.text[0]).toMatch(notEnrolled);
        // The column sits under "Term 1", left of the Term 2 group.
        const page = cases.late.layout[0];
        const ne = page.items.filter((i) => !i.rot && /^Not( enrolled)?$/.test(norm(i.str))).sort((a, b) => a.y - b.y)[0];
        const t1 = findItem(page, "Term 1")!;
        const t2 = findItem(page, "Term 2")!;
        expect(ne.x).toBeGreaterThanOrEqual(t1.x - 30);
        expect(ne.x).toBeLessThan(t2.x);
      } else expect(cases.late.text[0]).not.toMatch(notEnrolled);
      expect(cases.full.text[0]).not.toMatch(notEnrolled);
    });

    it("keeps every printed word inside the page's right margin", () => {
      for (const r of [cases.full, cases.late]) {
        const page = r.layout[0];
        const margin = r.c.def.layout.theme?.margin ?? 30;
        const right = page.width - margin * 0.75 + 0.75; // card padding is the theme margin in CSS px
        const over = page.items.filter((i) => !i.rot && i.x + i.w > right);
        expect(over.map((i) => `${i.str}@${(i.x + i.w).toFixed(1)}`)).toEqual([]);
        expect(page.items.filter((i) => !i.rot && i.x < margin * 0.75 - 0.75)).toEqual([]);
      }
    });

    it("prints the decision the template asks for", () => {
      const d = cases.full.c.def.calculation.decision;
      const s = studentOf(cases.full.c.R, full);
      const t = cases.full.text[0];
      const shows = d.mode !== "none" && (d.on !== "annual" || view.kind === "annual");
      if (!shows) {
        expect(t).not.toMatch(/DECISION/);
        return;
      }
      expect(s.decision?.value).toBeTruthy();
      expect(t).toMatch(/DECISION/);
      const block = cases.full.c.def.layout.blocks.find((b) => b.type === "decision")!;
      if (block.style === "checkboxes") for (const o of d.options) expect(t).toContain(o);
      else expect(t).toContain(`DECISION: ${s.decision!.value}`);
    });

    it("prints the grading scale or competence key, the key and the signatures", () => {
      const { def } = cases.full.c;
      const t = cases.full.text[0];
      const blocks = def.layout.blocks;
      const g = def.calculation.grade;
      if (blocks.some((b) => b.type === "grading_scale")) {
        expect(t).toContain("Grading Scale");
        const bands = g.type === "band" ? g.bands : BANDS.general;
        const sorted = [...bands].sort((a, z) => z.min - a.min);
        sorted.forEach((b, i) => {
          expect(t).toContain(`${b.min}-${i === 0 ? 100 : sorted[i - 1].min - 1}`);
        });
      }
      if (blocks.some((b) => b.type === "key")) {
        expect(t).toMatch(/KEY /);
        // The key lists only the columns this card shows.
        const T = def.layout.table;
        const cols = [...(view.kind === "annual" && T.period_annual?.length ? T.period_annual : T.period), ...(view.kind === "annual" ? T.annual : [])];
        if (!cols.includes("grade")) expect(t).not.toContain("Competent / Not Yet Competent");
        else if (g.type === "competence") expect(t).toContain("C / NYC: Competent / Not Yet Competent");
        else expect(t).toContain(`${def.layout.labels.grade}: Grade`);
        for (const k of cols.filter((x) => x.startsWith("comp:"))) {
          const comp = def.structure.components.find((x) => x.code === k.slice(5))!;
          expect(t).toContain(`${comp.code}: ${comp.label}`);
        }
      }
      const roles = blocks.flatMap((b) => (b.type === "signatures" || b.type === "grading_scale" ? b.signatures || [] : []));
      expect(roles.length).toBeGreaterThan(0);
      for (const role of roles) expect(t).toContain(`Signature of ${ROLE_LABELS[role]}:`);
      if (roles.includes("class_teacher")) expect(t).toContain(cases.full.c.data.class_teacher!);
      if (roles.some((r) => ["principal", "head_teacher", "headmaster"].includes(r))) expect(t).toContain(SCHOOL.head_name!);
    });

    it.each(["full", "late"])("%s learner: the QR decodes to that card's verification link", (who) => {
      const r = cases[who];
      const v = verificationFor(r.id);
      expect(decodeQr(r.pdf)).toBe(v.url);
      expect(r.text[0]).toContain(`Code ${v.code} · version 1`);
      expect(watermarksOf(r.layout[0])).toEqual([]);
    });
  });

  it("termly card of a learner not enrolled that term: only the collapsed column, no numbers", async () => {
    const c = computeCase(key, { kind: "termly", term: 1 });
    const r = await render(c, late);
    expect(r.text[0]).toMatch(/Not enrolled/);
    const s = studentOf(c.R, late);
    for (const subj of c.data.subjects) {
      expect(expectedRow(c, s, subj.code).filter((v) => /\d/.test(v) && !(c.def.layout.table.leading || []).length)).toEqual([]);
      expect(findItem(r.layout[0], subj.name)).toBeDefined();
    }
  });
});

describe("Cambridge decision checkboxes", () => {
  it("ticks the learner's own decision and no other", async () => {
    const data = presetCohort("cambridge");
    const repeat = data.students.find((s) => s.decision === "Advised to repeat")!;
    expect(repeat).toBeDefined();
    const c = computeCase("cambridge", { kind: "annual" }, data);
    const r = await render(c, Number(repeat.id));
    const raster = rasterPage(r.pdf, 1, 200);
    const page = r.layout[0];
    const ticks: Record<string, number> = {};
    const overallY = findItem(page, c.def.layout.labels.overall!)!.y;
    for (const o of c.def.calculation.decision.options) {
      const item = page.items.find((i) => !i.rot && norm(i.str) === o && i.y > overallY)!;
      expect(item).toBeDefined();
      // The square sits just left of the option text: find its outline, then count ink inside it.
      const search = { x: item.x - 12, y: item.y - 12, w: 11.5, h: 16 };
      const xs: number[] = [];
      const ys: number[] = [];
      for (let y = Math.floor(search.y * raster.scale); y < (search.y + search.h) * raster.scale; y++)
        for (let x = Math.floor(search.x * raster.scale); x < (search.x + search.w) * raster.scale; x++) {
          const i = (y * raster.width + x) * 4;
          if (raster.data[i] < 100 && raster.data[i + 1] < 100 && raster.data[i + 2] < 100) {
            xs.push(x);
            ys.push(y);
          }
        }
      expect(xs.length).toBeGreaterThan(20); // the outline is there
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)].map((v) => v / raster.scale);
      const bw = x1 - x0;
      const bh = y1 - y0;
      expect(Math.abs(bw - bh)).toBeLessThan(1.5); // a square
      ticks[o] = darkPixels(raster, { x: x0 + bw * 0.25, y: y0 + bh * 0.25, w: bw * 0.5, h: bh * 0.5 });
    }
    expect(ticks["Advised to repeat"]).toBeGreaterThan(8);
    expect(ticks.Promoted).toBeLessThan(3);
    expect(ticks.Dismissed).toBeLessThan(3);
  });
});

describe("Cambridge annual (printed-card reference numbers)", () => {
  it("Amani Keza: Coding & Robotics 240 out of /300, overall 77.89%", async () => {
    const c = computeCase("cambridge", { kind: "annual" });
    const r = await render(c, 1);
    const row = subjectRow(r.layout[0], "Coding & Robotics");
    expect(containsRun(row, ["79", "B", "72.14", "73", "B", "69.00", "88", "A", "71.63", "240", "A", "70.48"])).toBe(true);
    expect(r.text[0]).toContain("/300");
    expect(containsRun(subjectRow(r.layout[0], "Overall Average"), ["73.33%", "78.00%", "82.33%", "77.89%"])).toBe(true);
  });

  it("Teta Ineza (joined in Term 2): annual out of /200, overall 68.11%", async () => {
    const c = computeCase("cambridge", { kind: "annual" });
    const r = await render(c, 2);
    expect(r.text[0]).toContain("/200");
    expect(containsRun(subjectRow(r.layout[0], "Mathematics"), ["39", "F", "68.13", "49", "E", "68.63", "88", "E", "67.63"])).toBe(true);
    expect(containsRun(subjectRow(r.layout[0], "Overall Average"), ["65.67%", "70.56%", "68.11%"])).toBe(true);
  });
});
