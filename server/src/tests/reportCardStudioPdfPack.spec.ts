/**
 * Report Card Studio class packs: 40 invented learners per preset, termly
 * and annual, streamed (plan 15: <= 12 s, flat memory, progress reported),
 * each page the right learner with the engine's numbers and their own QR.
 * Also the document path (renderClassReportCardsPdf) with a mixed Studio +
 * legacy pack (TESTING_HANDOVER 4.5) and the cover's page numbers.
 *
 * No database. Run: cd server && TZ=UTC npx jest reportCardStudioPdfPack
 */
import { execFileSync } from "child_process";
import v8 from "v8";
import vm from "vm";
import { PassThrough, Writable } from "stream";
import { compute, presetDefinition, type PresetKey } from "../vendor/report-card-engine";
import {
  StudioPdfError,
  registerAssetBytesProvider,
  streamStudioClassPack,
  type StudioCardInput,
} from "../services/reportCardPdf";
import { renderClassReportCardsPdf } from "../services/reportCardDocumentPdf";
import {
  SCHOOL,
  bigCohort,
  cleanTmp,
  decodeQr,
  expectedOverall,
  imageObjects,
  legacyDoc,
  pdfLayout,
  pdfPagesText,
  solidPng,
  studentOf,
  studioDoc,
  verificationFor,
  watermarksOf,
  type Case,
} from "./reportCardStudioPdf.helpers";

jest.setTimeout(120_000);

afterAll(() => {
  registerAssetBytesProvider(undefined);
  cleanTmp();
});
beforeAll(() => registerAssetBytesProvider(undefined));

/**
 * A real garbage collector call, so memory is measured as what the pack
 * retains rather than how much garbage V8 has not collected yet.
 */
v8.setFlagsFromString("--expose_gc");
const gc = vm.runInNewContext("gc") as () => void;
const liveMb = () => {
  gc();
  const m = process.memoryUsage();
  return (m.heapUsed + m.external) / 1024 / 1024;
};

const PACK_BUDGET_MS = 12_000;
const PACK_BUDGET_MB = 150;

function bigCase(key: PresetKey, view: Case["view"]): Case {
  const def = presetDefinition(key);
  const data = bigCohort(key, 40);
  return { key, def, data, view, R: compute(def, data, view) };
}

const cardsOf = (c: Case, extra: Partial<StudioCardInput> = {}): StudioCardInput[] =>
  c.data.students.map((st) => ({ result: c.R, studentId: st.id, school: SCHOOL, verification: verificationFor(st.id), issued: true, ...extra }));

/** Streams a pack into memory, recording how many bytes had arrived at each progress report. */
async function streamPack(
  cards: Iterable<StudioCardInput> | AsyncIterable<StudioCardInput>,
  opts: Parameters<typeof streamStudioClassPack>[2] & { onCard?: (n: number) => void } = {},
  out: Writable = new PassThrough(),
) {
  const chunks: Buffer[] = [];
  let bytes = 0;
  out.on("data", (c: Buffer) => {
    chunks.push(c);
    bytes += c.length;
  });
  const progress: Array<[number, number | undefined, number]> = [];
  const t0 = Date.now();
  let pauseMs = 0;
  const res = await streamStudioClassPack(cards, out, {
    ...opts,
    onProgress: (d, t) => {
      progress.push([d, t, bytes]);
      const p0 = Date.now();
      opts.onCard?.(d);
      pauseMs += Date.now() - p0; // measuring memory is not the renderer's time
    },
  });
  return { res, pdf: Buffer.concat(chunks), progress, ms: Date.now() - t0 - pauseMs };
}

describe.each(["normal", "tvet", "cambridge"] as PresetKey[])("%s: 40-learner class pack", (key) => {
  describe.each([{ kind: "termly", term: 3 } as const, { kind: "annual" } as const])("$kind", (view) => {
    let c: Case;
    let run: Awaited<ReturnType<typeof streamPack>>;
    let rssDelta = 0;
    const live: number[] = [];
    let pages: string[];

    beforeAll(async () => {
      c = bigCase(key, view);
      live.push(liveMb());
      const rss0 = process.memoryUsage().rss;
      let peakRss = rss0;
      run = await streamPack(cardsOf(c), {
        total: 40,
        title: `Report Cards - ${c.data.class_name}`,
        onCard: (n) => {
          peakRss = Math.max(peakRss, process.memoryUsage().rss);
          if (n % 10 === 0) live.push(liveMb());
        },
      });
      rssDelta = (peakRss - rss0) / 1024 / 1024;
      pages = pdfPagesText(run.pdf);
    });

    it("stays within the plan's budget (<= 12 s, <= 150 MB) and reports progress for every card", () => {
      expect(run.ms).toBeLessThanOrEqual(PACK_BUDGET_MS);
      expect(rssDelta).toBeLessThanOrEqual(PACK_BUDGET_MB);
      // Flat with class size: what is retained after card 40 is about what was retained after card 10.
      expect(live).toHaveLength(5);
      expect(live[4] - live[1]).toBeLessThan(20);
      expect(run.res.cards).toBe(40);
      expect(run.progress.map((p) => p[0])).toEqual(Array.from({ length: 40 }, (_, i) => i + 1));
      expect(run.progress.every((p) => p[1] === 40)).toBe(true);
    });

    it("is streamed: pages leave before the last card is drawn", () => {
      const atHalf = run.progress[19][2];
      expect(atHalf).toBeGreaterThan(run.pdf.length * 0.25);
      expect(run.progress[39][2]).toBeLessThan(run.pdf.length);
    });

    it("prints one page per learner, in order, each with that learner's own overall %", () => {
      expect(run.res.pages).toBe(40);
      expect(pages).toHaveLength(40);
      c.data.students.forEach((st, i) => {
        const t = pages[i];
        expect(t).toContain(st.name!);
        for (const other of [c.data.students[(i + 1) % 40], c.data.students[(i + 39) % 40]]) expect(t).not.toContain(`${other.registration}`);
        for (const v of expectedOverall(c, studentOf(c.R, st.id))) expect(t).toContain(v);
      });
      expect(pages[1]).toMatch(view.kind === "annual" ? /Not enrolled/ : /Term 3/);
    });

    it("pages have the template's orientation, and the QR on each sampled page is that learner's", () => {
      const layout = pdfLayout(run.pdf);
      for (const p of layout) {
        if (key === "cambridge") expect(p.width).toBeGreaterThan(p.height);
        else expect(p.height).toBeGreaterThan(p.width);
      }
      for (const i of [0, 1, 19, 39]) expect(decodeQr(run.pdf, i + 1)).toBe(verificationFor(c.data.students[i].id).url);
    });
  });
});

describe("class pack streaming behaviour", () => {
  const c = bigCase("normal", { kind: "termly", term: 2 });

  it("loads a brand image once per pack and embeds it once per PDF", async () => {
    const logo = solidPng(120, 60, "#0033CC");
    const calls: number[] = [];
    const getAssetBytes = async (id: number) => {
      calls.push(id);
      return { bytes: logo, mime: "image/png" };
    };
    const { pdf } = await streamPack(cardsOf(c, { brand: { logo: "asset:41" } }), { getAssetBytes });
    expect(calls).toEqual([41]);
    // The same image objects as a single card carries (an RGBA PNG is an image plus its soft mask).
    const single = await streamPack(cardsOf(c, { brand: { logo: "asset:41" } }).slice(0, 1), { getAssetBytes });
    expect(imageObjects(single.pdf)).toBeGreaterThanOrEqual(1);
    expect(imageObjects(pdf)).toBe(imageObjects(single.pdf));
  });

  it("accepts cards from an async generator (prepared one at a time)", async () => {
    let made = 0;
    async function* gen() {
      for (const card of cardsOf(c).slice(0, 5)) {
        made++;
        yield card;
      }
    }
    const { res, progress } = await streamPack(gen(), { total: 5 });
    expect(res.cards).toBe(5);
    expect(made).toBe(5);
    expect(progress.map((p) => p[0])).toEqual([1, 2, 3, 4, 5]);
  });

  it("waits for a slow reader (backpressure) and still finishes a whole PDF", async () => {
    const chunks: Buffer[] = [];
    const slow = new Writable({
      highWaterMark: 1024,
      write(chunk: Buffer, _enc, cb) {
        chunks.push(chunk);
        setTimeout(cb, 1);
      },
    });
    const res = await streamStudioClassPack(cardsOf(c).slice(0, 6), slow, {});
    const pdf = Buffer.concat(chunks);
    expect(res.cards).toBe(6);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.subarray(-6).toString()).toContain("%%EOF");
    expect(pdfPagesText(pdf)).toHaveLength(6);
  });

  it("rejects with STUDENT_NOT_IN_RESULT when a card's learner is not in its result", async () => {
    const cards = cardsOf(c).slice(0, 3);
    cards[1] = { ...cards[1], studentId: 999_999 };
    const out = new PassThrough();
    out.resume();
    await expect(streamStudioClassPack(cards, out, {})).rejects.toMatchObject({ code: "STUDENT_NOT_IN_RESULT" });
    await expect(streamStudioClassPack(cards, new PassThrough().resume(), {})).rejects.toBeInstanceOf(StudioPdfError);
  });

  it("an empty pack is a valid one-page PDF", async () => {
    const { res, pdf } = await streamPack([], {});
    expect(res).toEqual({ cards: 0, pages: 1 });
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  });
});

// ─── the document path: renderClassReportCardsPdf ───────────────────────────

describe("renderClassReportCardsPdf (cover + cards)", () => {
  const OPTS = { verificationBaseUrl: "https://tm.example" };

  it("mixed Studio (landscape Cambridge, portrait Normal) + legacy pack: each card on its own page size", async () => {
    const cam = bigCase("cambridge", { kind: "annual" });
    const nor = bigCase("normal", { kind: "termly", term: 2 });
    const docs = [studioDoc(cam, cam.data.students[0].id as number), studioDoc(nor, nor.data.students[3].id as number), legacyDoc(77, "Teta Ineza")];
    const pdf = await renderClassReportCardsPdf(docs, { class_name: "Grade 1 A", term: "Term 3", academic_year: "2025-2026" }, OPTS);
    const layout = pdfLayout(pdf);
    const text = pdfPagesText(pdf);
    expect(layout).toHaveLength(4); // cover + 3 cards
    expect(layout[0].height).toBeGreaterThan(layout[0].width); // cover A4 portrait
    const pageOf = (name: string) => text.findIndex((t, i) => i > 0 && t.includes(name));
    const camPage = pageOf(cam.data.students[0].name!);
    const norPage = pageOf(nor.data.students[3].name!);
    const legPage = pageOf("Teta Ineza");
    expect(new Set([camPage, norPage, legPage]).size).toBe(3);
    expect(layout[camPage].width).toBeGreaterThan(layout[camPage].height);
    expect(layout[norPage].height).toBeGreaterThan(layout[norPage].width);
    expect(layout[legPage].height).toBeGreaterThan(layout[legPage].width);
    expect(text[camPage]).toContain("STUDENT ANNUAL REPORT");
    expect(text[norPage]).toContain("REPORT CARD");
    // QR of each card: Studio cards their own code, the legacy card the legacy link.
    expect(decodeQr(pdf, camPage + 1)).toBe(verificationFor(cam.data.students[0].id).url);
    expect(decodeQr(pdf, norPage + 1)).toBe(verificationFor(nor.data.students[3].id).url);
    expect(decodeQr(pdf, legPage + 1)).toBe("https://tm.example/api/public/verify/report-card/11111111-0000-4000-8000-000000000077?v=2");
  });

  it("the school's JPEG letterhead footer is printed in colour under every Studio card", async () => {
    let jpeg: Buffer;
    try {
      jpeg = execFileSync("magick", ["-size", "400x60", "xc:#0033CC", "jpg:-"]);
    } catch {
      return; // ImageMagick missing
    }
    const c = bigCase("normal", { kind: "termly", term: 2 });
    const docs = c.data.students.slice(0, 2).map((st) => studioDoc(c, st.id as number));
    const letterhead = { schoolName: SCHOOL.name, header: null, footer: { data: jpeg, width: 400, height: 60 }, footerLines: ["Sample District · office@hillside.example"] };
    const pdf = await renderClassReportCardsPdf(docs, { class_name: "Grade 1 A", term: "Term 2", academic_year: "2025-2026" }, { ...OPTS, letterhead });
    const raw = pdf.toString("latin1");
    expect(raw).toMatch(/\/ColorSpace \/DeviceRGB\s*\/Filter \/DCTDecode/);
    expect(raw).not.toMatch(/\/ColorSpace \/DeviceGray\s*\/Filter \/DCTDecode/);
    const text = pdfPagesText(pdf);
    for (let i = 1; i < text.length; i++) expect(text[i]).toContain("Sample District · office@hillside.example");
    // The cards stay above the footer: their QR codes still decode (cards come in ranking order).
    expect([decodeQr(pdf, 2), decodeQr(pdf, 3)].sort()).toEqual(docs.map((d) => verificationFor(d.student.id).url).sort());
  });

  it("40 Studio documents (sliced payloads) render within the budget, one page per card after the cover", async () => {
    const c = bigCase("tvet", { kind: "annual" });
    const docs = c.data.students.map((st) => studioDoc(c, st.id as number, st.id === 1001 ? "draft" : "approved"));
    const t0 = Date.now();
    const pdf = await renderClassReportCardsPdf(docs, { class_name: c.data.class_name!, term: "Term 3", academic_year: "2025-2026" }, OPTS);
    expect(Date.now() - t0).toBeLessThanOrEqual(PACK_BUDGET_MS);
    const text = pdfPagesText(pdf);
    const cover = text.findIndex((t) => t.includes("LEARNER'S ASSESSMENT REPORT"));
    expect(text.length - cover).toBe(40);
    const draftPage = text.findIndex((t, i) => i >= cover && t.includes(c.data.students[0].name!));
    expect(text[draftPage]).toContain("The QR code is added when the card is approved.");
    const layout = pdfLayout(pdf);
    expect(watermarksOf(layout[draftPage])).toEqual(["PROVISIONAL"]);
    // Approved cards: no watermark.
    layout.forEach((p, i) => {
      if (i >= cover && i !== draftPage) expect(watermarksOf(p)).toEqual([]);
    });
  });

  it("the cover's page column points at the page each card starts on, even when a card takes two pages", async () => {
    // A card with many subjects breaks across pages (it does not fit even when shrunk).
    const long = bigCase("normal", { kind: "termly", term: 2 });
    const subjects = Array.from({ length: 48 }, (_, i) => ({ code: `S${i}`, name: `Subject number ${i + 1}`, group: i % 2 ? "core" : "non_core", teacher: "A. Uwimana" }));
    const data = { ...long.data, subjects, students: long.data.students.slice(0, 3).map((st) => ({ ...st, marks: Object.fromEntries(Object.entries(st.marks || {}).map(([t, m]) => [t, Object.fromEntries(subjects.map((s, k) => [s.code, Object.values(m)[k % 9]]))])) })) };
    const lc: Case = { ...long, data, R: compute(long.def, data, long.view) };
    const docs = data.students.map((st) => studioDoc(lc, st.id as number));
    const pdf = await renderClassReportCardsPdf(docs, { class_name: "Grade 1 A", term: "Term 2", academic_year: "2025-2026" }, OPTS);
    const text = pdfPagesText(pdf);
    expect(text.length).toBeGreaterThan(1 + docs.length); // the cards really are longer than a page
    const layout = pdfLayout(pdf);
    const cover = layout[0];
    for (const d of docs) {
      const actual = text.findIndex((t, i) => i > 0 && t.includes(d.student.name)) + 1;
      // The ranking row (the "Top of the class" tile may print the same name higher up).
      const nameItem = cover.items.filter((i) => i.str.trim() === d.student.name).sort((a, b) => b.y - a.y)[0];
      expect(nameItem).toBeDefined();
      const row = cover.items.filter((i) => Math.abs(i.y - nameItem.y) < 4 && /^\d+$/.test(i.str.trim())).sort((a, b) => a.x - b.x);
      const printed = Number(row[row.length - 1].str);
      expect(printed).toBe(actual);
    }
  });
});
