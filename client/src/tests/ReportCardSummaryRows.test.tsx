import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import ResultsTableBlock from "../components/ReportCard/blocks/ResultsTableBlock";
import { buildContext } from "../components/ReportCard/blocks/context";
import { DATASETS, PRESETS, compute, type TemplateDefinition } from "../vendor/report-card-engine";

/**
 * The summary rows of a Studio card follow the official TVET layout: TOTALS
 * has the maximum under W and a total under each of FA, IA, CA and TO;
 * percentage, position and conduct are centred across the whole term.
 */
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
const draw = (mutate?: (def: TemplateDefinition) => void, view: Parameters<typeof compute>[2] = { kind: "termly", term: 1 }) => {
  const def = clone(PRESETS.tvet);
  mutate?.(def);
  const result = compute(def, DATASETS.tvet, view);
  const ctx = buildContext({ def, result, school: { name: "Sample School", code: "SS" } as never })!;
  const props = { block: { id: "t", type: "results_table" }, ctx } as unknown as Parameters<typeof ResultsTableBlock>[0];
  const { container } = render(<ResultsTableBlock {...props} />);
  return { container, s: ctx.s };
};
const cell = (c: HTMLElement, key: string) => c.querySelector(`[data-sum="${key}"]`) as HTMLTableCellElement | null;
/** Leaf column a cell starts at, counting the spans before it. */
const startCol = (td: HTMLTableCellElement) => {
  let at = 0;
  for (let p = td.previousElementSibling as HTMLTableCellElement | null; p; p = p.previousElementSibling as HTMLTableCellElement | null) at += p.colSpan || 1;
  return at;
};

describe("summary rows of a Studio card", () => {
  it("TOTALS: the maximum under W, then a total under each of FA, IA, CA and TO", () => {
    const { container, s } = draw();
    const sm = s.summary[1]!;
    // Columns: 0 modules, 1 W, 2 FA, 3 IA, 4 CA, 5 TO.
    expect(startCol(cell(container, "totals:max")!)).toBe(1);
    expect(Number(cell(container, "totals:max")!.textContent)).toBeCloseTo(sm.max, 2);
    expect(startCol(cell(container, "totals:1:comp:FA")!)).toBe(2);
    expect(Number(cell(container, "totals:1:comp:FA")!.textContent)).toBeCloseTo(sm.parts.FA!, 2);
    expect(startCol(cell(container, "totals:1:comp:CA")!)).toBe(4);
    expect(Number(cell(container, "totals:1:comp:CA")!.textContent)).toBeCloseTo(sm.parts.CA!, 2);
    const to = cell(container, "totals:1:total")!;
    expect(startCol(to)).toBe(5);
    expect(Number(to.textContent)).toBeCloseTo(sm.total, 2);
    // A component with no marks this term shows a dash, never a made-up zero.
    if (sm.parts.IA == null) expect(cell(container, "totals:1:comp:IA")!.textContent).toBe("–");
  });

  it("PERCENTAGE, POSITION and Conduct span the term's marks group (FA to TO)", () => {
    const { container } = draw();
    for (const key of ["overall", "position", "conduct"]) {
      const td = cell(container, `${key}:1`)!;
      expect(td.colSpan).toBe(4);
      expect(startCol(td)).toBe(2);
    }
    expect(cell(container, "overall:1")!.textContent).toMatch(/%$/);
  });

  it("with no weight column, the total keeps its maximum beside it", () => {
    const { container } = draw((def) => {
      def.layout.table.leading = [];
    });
    expect(cell(container, "totals:max")).toBeNull();
    expect(cell(container, "totals:1:total")!.textContent).toMatch(/^[\d.]+ \/ [\d.]+$/);
  });

  it("the year card puts the year's maximum under W and the year's total and % under their columns", () => {
    const { container, s } = draw(undefined, { kind: "annual" });
    const year = s.summary.annual!;
    expect(Number(cell(container, "totals:max")!.textContent)).toBeCloseTo(year.max, 2);
    expect(Number(cell(container, "totals:annual:total")!.textContent)).toBeCloseTo(year.total, 2);
    expect(cell(container, "totals:annual:pct")!.textContent).toMatch(/%$/);
    expect(cell(container, "totals:annual:grade")!.textContent).toBe("");
  });
});
