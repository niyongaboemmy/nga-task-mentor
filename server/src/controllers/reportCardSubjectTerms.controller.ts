import type { Request, Response } from "express";
import { Op, col, fn } from "sequelize";
import { ReportCard } from "../models/ReportCard.model";
import { SubjectAssessmentMapping } from "../models";
import { loadSchoolDirectory, type SchoolDirectory } from "../services/schoolDirectory";
import { resolveAcademicYearId } from "../utils/misUtils";
import { sendControllerError } from "../utils/controllerErrors";
import { getReportCardScheme } from "../services/tenantSettings";
import { listSubjectInfo } from "../services/reportCardDocument";
import { recordControlEvents } from "../services/reportCardRelease";
import { periodKey, setSubjectsForTerm, subjectsOffForYear } from "../services/reportCardSubjectTerms";
import { clearInstructorOverviewCache, clearMarksAttentionCache } from "./instructorOverview.controller";
import { clearReportAnalyticsCache } from "./reportAnalytics.controller";
import { clearAdminReportsCache } from "./adminReports.controller";
import type { SubjectTermsPayload } from "../validations/reportCardRelease.validation";

/** The audit trail's name for the switch (ControlHistory reads it). */
export const SUBJECT_TERM_FIELD = "subject_on_card";

const termPart = (term: string) => periodKey(term, "x").split("|")[1];

async function directoryOrNull(req: Request): Promise<SchoolDirectory | null> {
  try {
    return await loadSchoolDirectory(req, (await resolveAcademicYearId(req)) ?? null);
  } catch {
    return null;
  }
}

/**
 * GET /api/report-cards/subject-terms?academic_year=&terms=Term 1,Term 2,Term 3
 * Every subject taught this year with the terms it is switched off for, how
 * many assessments are mapped to it per term (what stops counting when it is
 * off) and its weight on the card.
 */
export const getSubjectTerms = async (req: Request, res: Response) => {
  try {
    const year = String(req.query.academic_year ?? "").trim();
    const terms = [
      ...new Set(
        String(req.query.terms ?? "")
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
      ),
    ].slice(0, 6);
    if (!year || !terms.length) return res.status(400).json({ success: false, message: "academic_year and terms are required" });

    const [catalogue, scheme, directory, offByTerm, mappedRows, frozenRows] = await Promise.all([
      listSubjectInfo(req),
      getReportCardScheme(),
      directoryOrNull(req),
      subjectsOffForYear(year),
      SubjectAssessmentMapping.findAll({
        where: { academic_year: year, term: { [Op.in]: terms } },
        attributes: ["subject_id", "term", [fn("COUNT", col("id")), "items"]],
        group: ["subject_id", "term"],
        raw: true,
      }),
      ReportCard.findAll({
        where: { academic_year: year, term: { [Op.in]: terms }, status: { [Op.in]: ["approved", "published"] } },
        attributes: ["term", [fn("COUNT", col("id")), "n"]],
        group: ["term"],
        raw: true,
      }),
    ]);

    const offOf = (term: string) => new Set(offByTerm[termPart(term)] ?? []);
    const offSets = new Map(terms.map((t) => [t, offOf(t)]));
    const mapped = new Map<number, Record<string, number>>();
    for (const r of mappedRows as any[]) {
      const sid = Number(r.subject_id);
      mapped.set(sid, { ...(mapped.get(sid) ?? {}), [String(r.term)]: Number(r.items) });
    }

    // Taught this year, or already touched (switched off, or with mapped work): never the whole catalogue.
    const taught = directory?.assignments_available ? new Set(directory.subject_class_groups.keys()) : null;
    const touched = new Set<number>([...mapped.keys(), ...[...offSets.values()].flatMap((s) => [...s])]);
    const tvet = scheme.builder === "tvet";
    const subjects = catalogue
      .filter((m) => !taught || taught.has(m.id) || touched.has(m.id))
      .map((m) => {
        const override = scheme.tvet.module_weights[String(m.id)] ?? null;
        const mis = m.learning_hours ?? null;
        const own = scheme.subject_weights[String(m.id)] ?? null;
        return {
          subject_id: m.id,
          name: m.name,
          code: m.code,
          category: m.category,
          classes: directory?.subject_class_groups.get(m.id)?.length ?? 0,
          weight: tvet ? (override ?? mis ?? scheme.tvet.default_module_weight) : (own ?? 1),
          weight_source: (tvet ? (override != null ? "school" : mis != null ? "mis" : "default") : own != null ? "school" : "default") as "school" | "mis" | "default",
          off_terms: terms.filter((t) => offSets.get(t)!.has(m.id)),
          mapped: mapped.get(m.id) ?? {},
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    const frozen: Record<string, number> = {};
    for (const r of frozenRows as any[]) frozen[String(r.term)] = Number(r.n);
    res.status(200).json({
      success: true,
      data: {
        academic_year: year,
        builder: scheme.builder,
        terms: terms.map((t) => ({ term: t, off: subjects.filter((s) => s.off_terms.includes(t)).length, frozen_cards: frozen[t] ?? 0 })),
        subjects,
      },
    });
  } catch (error) {
    sendControllerError(res, error, "getSubjectTerms");
  }
};

/**
 * PUT /api/report-cards/subject-terms { academic_year, term, subject_ids, enabled }
 * Switches subjects on or off for one term, school-wide. Marks and mappings
 * are kept. Cards already approved or published keep what they showed until
 * they are returned and approved again.
 */
export const putSubjectTerms = async (req: Request, res: Response) => {
  try {
    const body = req.body as SubjectTermsPayload;
    const catalogue = await listSubjectInfo(req);
    const nameOf = new Map(catalogue.map((m) => [m.id, m.name]));
    const unknown = catalogue.length ? body.subject_ids.filter((id) => !nameOf.has(id)) : [];
    if (unknown.length) {
      return res.status(404).json({ success: false, code: "UNKNOWN_SUBJECT", message: `${unknown.length === 1 ? "A subject" : `${unknown.length} subjects`} in this request ${unknown.length === 1 ? "is" : "are"} not in your school's list. Reload the page and try again.` });
    }
    const { changed, off } = await setSubjectsForTerm(body.subject_ids, body.term, body.academic_year, body.enabled, (req as any).user?.id ?? null);
    if (changed.length) {
      clearInstructorOverviewCache();
      clearMarksAttentionCache();
      clearReportAnalyticsCache();
      clearAdminReportsCache();
      await recordControlEvents(
        req,
        changed.map((id) => ({
          scope: "school" as const,
          scope_id: id,
          term: body.term,
          academic_year: body.academic_year,
          field: SUBJECT_TERM_FIELD,
          old_value: !body.enabled,
          new_value: body.enabled,
          reason: nameOf.get(id) ?? `Subject #${id}`,
        })),
      );
    }
    const frozen = body.enabled
      ? 0
      : await ReportCard.count({ where: { term: body.term, academic_year: body.academic_year, status: { [Op.in]: ["approved", "published"] } } });
    const n = changed.length;
    const what = n === 1 ? (nameOf.get(changed[0]) ?? "The subject") : `${n} subjects`;
    res.status(200).json({
      success: true,
      message: n === 0 ? "Nothing to change." : `${what} switched ${body.enabled ? "on" : "off"} for ${body.term}.`,
      data: { changed, off, frozen_cards: frozen },
    });
  } catch (error: any) {
    if (error?.status) return res.status(error.status).json({ success: false, message: error.message });
    sendControllerError(res, error, "putSubjectTerms");
  }
};
