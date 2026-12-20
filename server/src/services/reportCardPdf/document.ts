import PDFDocument from "pdfkit";
import type { RankResult, ResultSet, StudentId } from "../../vendor/report-card-engine";
import type { ReportCardDocument } from "../reportCardDocument";
import { isIssued, logoPath, verificationUrl, type PdfOptions } from "../reportCardPdfCommon";
import { MM, hasFooter, letterheadFrame, stampLetterhead, type LetterheadOptions } from "../documentLetterhead";
import type { ImageLoader } from "./assets";
import { drawPreparedCard, prepareStudioCard, studioPageOptions, type PreparedCard } from "./render";
import { PDF_STRINGS as S } from "./strings";
import type { GetAssetBytes, LearnerExtras, SchoolDetails, StudioCardInput, StudioDocPayload } from "./types";

/**
 * The bridge between ReportCardDocuments and the Studio renderer. A document
 * built from a published template carries `studio` (StudioDocPayload); old
 * snapshots don't, and keep the legacy Normal / TVET renderers.
 */

export type StudioDocPdfOptions = PdfOptions & { getAssetBytes?: GetAssetBytes };

/** The Studio payload of a document, or null for legacy documents. */
export function studioPayloadOf(doc: ReportCardDocument): StudioDocPayload | null {
  const p = (doc as ReportCardDocument & { studio?: unknown }).studio as Partial<StudioDocPayload> | null | undefined;
  if (!p || typeof p !== "object") return null;
  const R = p.result as Partial<ResultSet> | undefined;
  const ok =
    typeof p.template_version_id === "number" &&
    p.student_id != null &&
    !!R &&
    !!R.def &&
    !!R.def.layout &&
    Array.isArray(R.def.layout.blocks) &&
    Array.isArray(R.students) &&
    Array.isArray(R.periods) &&
    !!R.data;
  return ok ? (p as StudioDocPayload) : null;
}

function sliceRanks(r: RankResult | null | undefined, key: string): RankResult | null {
  if (!r) return null;
  const place = r.ranks[key];
  return { ranks: place != null ? { [key]: place } : {}, of: r.of, explain: r.explain };
}

/**
 * The part of a class ResultSet one learner's card needs: that learner's
 * results and only their own places in the rankings (class averages and "of
 * N" stay). Small enough to keep in each snapshot, and it never carries
 * classmates' marks.
 */
export function sliceResultForStudent(R: ResultSet, studentId: StudentId): ResultSet {
  const key = String(studentId);
  const students = R.students.filter((s) => String(s.st.id) === key);
  const positions: ResultSet["positions"] = {};
  for (const [k, v] of Object.entries(R.positions)) {
    const sl = sliceRanks(v, key);
    if (sl) (positions as Record<string, RankResult>)[k] = sl;
  }
  const subjectPositions: ResultSet["subjectPositions"] = {};
  for (const [code, byPeriod] of Object.entries(R.subjectPositions)) {
    const out: Record<string, RankResult | null> = {};
    for (const [k, v] of Object.entries(byPeriod)) out[k] = sliceRanks(v, key);
    subjectPositions[code] = out;
  }
  return {
    ...R,
    data: { ...R.data, students: R.data.students.filter((s) => String(s.id) === key) },
    students,
    positions,
    subjectPositions,
  };
}

function schoolFromDocument(doc: ReportCardDocument): SchoolDetails {
  return {
    name: doc.school.name,
    address_line: doc.school.address_line || null,
    contact_line: doc.school.contact_line || null,
  };
}

function extrasFromDocument(doc: ReportCardDocument): LearnerExtras {
  return {
    attendance: doc.attendance
      ? { present: doc.attendance.present, absent: doc.attendance.absent, excused: doc.attendance.excused, late: doc.attendance.late, sick: doc.attendance.sick, total: doc.attendance.total }
      : null,
    attributes: (doc.attributes || []).map((a) => ({ name: a.attribute_name, rating: a.rating })),
    comments: { class_teacher: doc.comments?.class_teacher ?? null, head_teacher: doc.comments?.head_teacher ?? null },
    next_term_begins_on: doc.next_term_begins_on,
  };
}

/** The renderer input for a Studio document; the payload's own values win over the document's. */
export function documentStudioInput(doc: ReportCardDocument, payload: StudioDocPayload, opts: PdfOptions): StudioCardInput {
  const school: SchoolDetails = { ...schoolFromDocument(doc), ...(payload.school || {}) };
  if (!school.logo_file) school.logo_file = logoPath(doc.school.logo) || null;
  const issued = isIssued(doc);
  // Every saved card carries a QR: the snapshot's code, else the card's own verification link.
  // Before approval the link answers "not approved yet", and the block says it is a preview.
  const verification =
    payload.verification ??
    (doc.card.uuid
      ? { code: issued ? doc.card.uuid.replace(/-/g, "").slice(0, 12).toUpperCase() : "", version: doc.card.version, url: verificationUrl(doc, opts.verificationBaseUrl) }
      : null);
  return {
    result: payload.result,
    studentId: payload.student_id,
    school,
    brand: payload.brand ?? null,
    verification,
    extras: { ...extrasFromDocument(doc), ...(payload.extras || {}) },
    issued,
  };
}

/** Prepares a document's card for drawing, or null when the document is legacy. */
export async function prepareStudioDocument(doc: ReportCardDocument, opts: StudioDocPdfOptions, loader?: ImageLoader): Promise<PreparedCard | null> {
  const payload = studioPayloadOf(doc);
  if (!payload) return null;
  return prepareStudioCard(documentStudioInput(doc, payload, opts), { mode: "issued", watermark: opts.watermark, getAssetBytes: opts.getAssetBytes }, loader);
}

/** One Studio document as a PDF, with the school's letterhead footer when it has one. */
export async function renderStudioDocumentPdf(doc: ReportCardDocument, card: PreparedCard, opts: StudioDocPdfOptions): Promise<Buffer> {
  const lh = hasFooter(opts.letterhead) ? opts.letterhead! : null;
  const pdf = new PDFDocument({
    autoFirstPage: false,
    margin: 30,
    bufferPages: !!lh,
    info: {
      Title: S.docTitle(doc.student.name, `${doc.card.term} ${doc.card.academic_year}`),
      Author: doc.school.name,
      Subject: S.docSubject,
    },
  });
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    pdf.on("data", (c: Buffer) => chunks.push(c));
    pdf.on("end", () => resolve(Buffer.concat(chunks)));
    pdf.on("error", reject);
    try {
      pdf.addPage(studioPageOptions(card.def));
      if (!lh) drawPreparedCard(pdf, card);
      else {
        const frame: LetterheadOptions = { header: false, sideMm: card.theme.margin * 0.75 / MM };
        drawPreparedCard(pdf, card, { reserve: letterheadFrame(pdf, lh, frame).bottom });
        stampLetterhead(pdf, lh, { ...frame, note: `${doc.student.name} · ${doc.card.term} ${doc.card.academic_year}` });
      }
      pdf.end();
    } catch (e) {
      reject(e);
    }
  });
}
