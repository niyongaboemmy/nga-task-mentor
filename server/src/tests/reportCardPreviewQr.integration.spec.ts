import crypto from "crypto";
import type { Request, Response } from "express";
import { ensureModelsRegistered, findSeededUserByRole } from "./testApp";
import { ReportCard } from "../models";
import { verifyReportCard } from "../controllers/reportCard.controller";
import { cardArt, isIssued } from "../services/reportCardPdfCommon";
import type { ReportCardDocument } from "../services/reportCardDocument";

/**
 * The QR code is on a report card's preview too (a card not approved yet):
 * the PDF draws it, and scanning it says "preview, not approved yet" without
 * naming the learner. Run with --runInBand.
 */
const RUN = crypto.randomBytes(3).toString("hex");
let card: ReportCard;

const ask = async (uuid: string, query: Record<string, string> = {}) => {
  let status = 0;
  let body: any = null;
  const res = { status: (s: number) => ((status = s), res), json: (b: unknown) => ((body = b), res) } as unknown as Response;
  await verifyReportCard({ params: { uuid }, query, headers: {} } as unknown as Request, res);
  return { status, body };
};

beforeAll(async () => {
  await ensureModelsRegistered();
  const misId = Number((await findSeededUserByRole("student")).mis_user_id);
  card = await ReportCard.create({ student_id: misId, term: "Term 1", academic_year: `QR ${RUN}`, status: "draft", attendance_present: 0, attendance_absent: 0, attendance_late: 0 } as any);
  await card.reload();
});

afterAll(async () => {
  await ReportCard.destroy({ where: { id: card.id } });
});

describe("report card preview QR", () => {
  it("draws the code on a card that is not approved yet, still marked provisional", async () => {
    const doc = { card: { status: "draft", version: 1, uuid: card.uuid }, school: { logo: null, logo_ref: null } } as unknown as ReportCardDocument;
    const art = await cardArt(doc, { verificationBaseUrl: "https://tm.example" });
    expect(isIssued(doc)).toBe(false);
    expect(Buffer.isBuffer(art.qr)).toBe(true);
    expect([art.watermark, art.url]).toEqual(["PROVISIONAL", `https://tm.example/api/public/verify/report-card/${card.uuid}?v=1`]);
  });

  it("says preview, not approved yet, when that code is scanned, and names nobody", async () => {
    for (const q of [{}, { v: "1" }] as Array<Record<string, string>>) {
      const r = await ask(card.uuid as string, q);
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ verified: false, provisional: true, data: { term: "Term 1", academic_year: `QR ${RUN}` } });
      expect(Object.keys(r.body.data).sort()).toEqual(["academic_year", "term"]);
    }
    expect((await ask(crypto.randomUUID())).status).toBe(404);
  });
});
