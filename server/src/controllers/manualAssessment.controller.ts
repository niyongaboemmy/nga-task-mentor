import { noCardIds } from "../services/reportCardStudentsOff";
import { Request, Response } from "express";
import { subjectsOffFor } from "../services/reportCardSubjectTerms";
import { autoMapNew, withinSeconds } from "../services/formativeAutoMap";
import { Op } from "sequelize";
import { ManualAssessment } from "../models/ManualAssessment.model";
import { ManualAssessmentScore } from "../models/ManualAssessmentScore.model";
import { SubjectAssessmentMapping } from "../models/SubjectAssessmentMapping.model";
import { ReportCard } from "../models/ReportCard.model";
import { ReportCardAssessment } from "../models/ReportCardAssessment.model";
import { sequelize } from "../config/database";
import type {
  CreateManualAssessmentPayload,
  UpdateManualAssessmentPayload,
  UpsertScoresPayload,
} from "../validations/manualAssessment.validation";
import { resolveCurrentAcademicPeriodNames } from "../utils/misUtils";
import { decide, Target } from "../vendor/nga-access";
import { denyResponse, depthFor, scopedAllow, scopedFilter } from "../access/policy";
import { misIdForLocalUser } from "../access/targets";

// ─── Access control v2: manual-assessment scope ──────────────────────────────
// Legacy: any MANUAL_ASSESSMENTS_* holder may act on every subject's
// assessments. v2 (shadow: logged; enforce: decides) scopes them to the
// assessment's subject (course_id = MIS subject id) or its creator (SELF).

const assessmentTarget = async (a: ManualAssessment): Promise<Target> => ({
  subjectId: a.course_id,
  ownerId: await misIdForLocalUser(a.created_by ?? null),
});

const mayActOn = (req: Request, cap: string, a: ManualAssessment, minDepth?: "detail") =>
  scopedAllow(req, { caps: cap, minDepth: minDepth ?? null, target: () => assessmentTarget(a), legacy: true });

// ─── POST /api/manual-assessments ────────────────────────────────────────────

export const createManualAssessment = async (req: Request, res: Response) => {
  try {
    const body = req.body as CreateManualAssessmentPayload;
    const userId: number | undefined = (req as any).user?.id;

    const mayCreate = await scopedAllow(req, {
      caps: "MANUAL_ASSESSMENTS_CREATE",
      target: { subjectId: Number(body.course_id) },
      legacy: true,
    });
    if (!mayCreate) return denyResponse(req, res, "Not authorized to create assessments for this subject");

    // A subject switched off for the term (Report card settings) is not taught then: no new marks to record.
    if ((await subjectsOffFor(body.term, body.academic_year)).has(Number(body.course_id))) {
      return res.status(409).json({
        success: false,
        code: "SUBJECT_OFF",
        message: "This subject is switched off for this term, so it is not on the report cards. An administrator can switch it on in Report card settings.",
      });
    }

    const assessment = await ManualAssessment.create({
      course_id:         body.course_id,
      title:             body.title,
      assessment_type:   body.assessment_type ?? null,
      assessment_number: body.assessment_number ?? null,
      assessment_date:   body.assessment_date ?? null,
      add_to_final_grade: body.add_to_final_grade !== undefined ? body.add_to_final_grade : true,
      max_score:         body.max_score,
      term:              body.term,
      academic_year:     body.academic_year,
      created_by:        userId ?? null,
    });

    // Its report card category: the end-of-term exam -> CA (EOT on a Normal card);
    // other recorded marks on a TVET card -> FA until a teacher maps them elsewhere.
    const autoMapped =
      assessment.add_to_final_grade !== false
        ? await withinSeconds(
            autoMapNew(req, {
              kind: "manual",
              id: assessment.id!,
              subject_id: Number(assessment.course_id),
              title: assessment.title,
              assessment_type: assessment.assessment_type ?? null,
              term: assessment.term,
              academic_year: assessment.academic_year,
            }),
            3,
            null,
          )
        : null;

    res.status(201).json({
      success: true,
      message: "Assessment created",
      data: assessment,
      report_card_category: autoMapped,
    });
  } catch (error) {
    console.error("createManualAssessment error:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// ─── GET /api/manual-assessments ─────────────────────────────────────────────
// Supports:
//   ?course_id=1             — single course (legacy)
//   ?course_ids=1,2,3        — multiple courses (Grades page)
//   &term=&academic_year=    — optional filters
//   &with_counts=true        — include recorded_count per assessment

export const listManualAssessments = async (req: Request, res: Response) => {
  try {
    let { course_id, course_ids, term, academic_year, with_counts } = req.query as {
      course_id?: string;
      course_ids?: string;
      term?: string;
      academic_year?: string;
      with_counts?: string;
    };

    // Previously term/academic_year were purely optional, so omitting them
    // returned assessments across every term for the course. Default to the
    // requester's current academic period so listings are scoped by default.
    if (!term && !academic_year) {
      const current = await resolveCurrentAcademicPeriodNames(req);
      term = current.term ?? undefined;
      academic_year = current.academicYear ?? undefined;
    }

    if (!course_id && !course_ids) {
      return res.status(400).json({ success: false, message: "course_id or course_ids is required" });
    }

    let courseIdList: number[] = [];
    if (course_ids) {
      courseIdList = course_ids.split(",").map(Number).filter((n) => !isNaN(n) && n > 0);
    } else if (course_id) {
      const parsed = parseInt(course_id, 10);
      if (isNaN(parsed)) {
        return res.status(400).json({ success: false, message: "course_id must be a number" });
      }
      courseIdList = [parsed];
    }

    if (courseIdList.length === 0) {
      return res.status(400).json({ success: false, message: "No valid course IDs provided" });
    }

    // v2: only subjects where the caller holds MANUAL_ASSESSMENTS_VIEW.
    courseIdList = await scopedFilter(req, courseIdList, "MANUAL_ASSESSMENTS_VIEW", async (snap) =>
      courseIdList.filter((subjectId) =>
        decide(snap, "MANUAL_ASSESSMENTS_VIEW", { subjectId }, depthFor("MANUAL_ASSESSMENTS_VIEW", "summary")).allowed,
      ),
    );

    const where: any = { course_id: { [Op.in]: courseIdList } };
    if (term) where.term = term;
    if (academic_year) where.academic_year = academic_year;

    const assessments = await ManualAssessment.findAll({
      where,
      order: [["assessment_date", "DESC"], ["created_at", "DESC"]],
    });

    if (with_counts === "true" && assessments.length > 0) {
      const ids = assessments.map((a) => a.id);
      const allScores = await ManualAssessmentScore.findAll({
        where: { manual_assessment_id: { [Op.in]: ids } },
        attributes: ["manual_assessment_id", "student_id"],
      });
      // A mark of a student who gets no report card this term is not counted as recorded.
      const noCard = (await noCardIds(req, term, academic_year)).mis;

      const countMap = new Map<number, number>();
      for (const s of allScores) {
        if (noCard.has(Number(s.student_id))) continue;
        countMap.set(s.manual_assessment_id, (countMap.get(s.manual_assessment_id) ?? 0) + 1);
      }

      const enriched = assessments.map((a) => ({
        ...(a.toJSON() as object),
        recorded_count: countMap.get(a.id) ?? 0,
      }));
      return res.status(200).json({ success: true, data: enriched });
    }

    res.status(200).json({ success: true, data: assessments });
  } catch (error) {
    console.error("listManualAssessments error:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// ─── PATCH /api/manual-assessments/:id ───────────────────────────────────────

export const updateManualAssessment = async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
      return res.status(400).json({ success: false, message: "Invalid ID" });
    }

    const body = req.body as UpdateManualAssessmentPayload;
    const assessment = await ManualAssessment.findByPk(id);

    if (!assessment) {
      return res.status(404).json({ success: false, message: "Assessment not found" });
    }
    if (!(await mayActOn(req, "MANUAL_ASSESSMENTS_EDIT", assessment))) {
      return denyResponse(req, res, "Not authorized to edit this assessment");
    }

    const updates: any = {};
    if (body.title             !== undefined) updates.title             = body.title;
    if (body.assessment_type   !== undefined) updates.assessment_type   = body.assessment_type;
    if (body.assessment_number !== undefined) updates.assessment_number = body.assessment_number;
    if (body.assessment_date   !== undefined) updates.assessment_date   = body.assessment_date;
    if (body.add_to_final_grade !== undefined) updates.add_to_final_grade = body.add_to_final_grade;
    if (body.max_score         !== undefined) updates.max_score         = body.max_score;

    await assessment.update(updates);

    res.status(200).json({ success: true, data: assessment });
  } catch (error) {
    console.error("updateManualAssessment error:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// ─── DELETE /api/manual-assessments/:id ──────────────────────────────────────

export const deleteManualAssessment = async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
      return res.status(400).json({ success: false, message: "Invalid ID" });
    }

    const assessment = await ManualAssessment.findByPk(id);
    if (!assessment) {
      return res.status(404).json({ success: false, message: "Assessment not found" });
    }
    if (!(await mayActOn(req, "MANUAL_ASSESSMENTS_DELETE", assessment))) {
      return denyResponse(req, res, "Not authorized to delete this assessment");
    }

    // Everything that points at the assessment goes with it, or nothing does:
    // its marks, its report card category, and its line on the draft cards.
    // A card past draft keeps its line (the route's approval lock refuses the
    // delete while an approved card holds the assessment).
    await sequelize.transaction(async (transaction) => {
      await ManualAssessmentScore.destroy({ where: { manual_assessment_id: id }, transaction });
      await SubjectAssessmentMapping.destroy({ where: { assessment_type: "manual", assessment_id: id }, transaction });
      const lines = await ReportCardAssessment.findAll({ where: { assessment_type: "manual", assessment_id: id }, attributes: ["id", "report_card_id"], transaction });
      if (lines.length) {
        const drafts = await ReportCard.findAll({ where: { id: { [Op.in]: [...new Set(lines.map((l) => l.report_card_id))] }, status: "draft" }, attributes: ["id"], transaction });
        const draftIds = new Set(drafts.map((c) => c.id!));
        const remove = lines.filter((l) => draftIds.has(l.report_card_id)).map((l) => l.id!);
        if (remove.length) await ReportCardAssessment.destroy({ where: { id: { [Op.in]: remove } }, transaction });
      }
      await assessment.destroy({ transaction });
    });

    res.status(200).json({ success: true, message: "Assessment deleted" });
  } catch (error) {
    console.error("deleteManualAssessment error:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// ─── GET /api/manual-assessments/:id/scores ──────────────────────────────────

export const getScores = async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
      return res.status(400).json({ success: false, message: "Invalid ID" });
    }

    const assessment = await ManualAssessment.findByPk(id);
    if (!assessment) {
      return res.status(404).json({ success: false, message: "Assessment not found" });
    }
    // Per-student marks: the detail depth.
    if (!(await mayActOn(req, "MANUAL_ASSESSMENTS_VIEW", assessment, "detail"))) {
      return denyResponse(req, res, "Not authorized to view these scores");
    }

    const scores = await ManualAssessmentScore.findAll({
      where: { manual_assessment_id: id },
    });

    res.status(200).json({ success: true, data: scores });
  } catch (error) {
    console.error("getScores error:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// ─── POST /api/manual-assessments/:id/scores ─────────────────────────────────

export const upsertScores = async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
      return res.status(400).json({ success: false, message: "Invalid ID" });
    }

    const { scores } = req.body as UpsertScoresPayload;

    const assessment = await ManualAssessment.findByPk(id);
    if (!assessment) {
      return res.status(404).json({ success: false, message: "Assessment not found" });
    }
    if (!(await mayActOn(req, "MANUAL_ASSESSMENTS_EDIT", assessment))) {
      return denyResponse(req, res, "Not authorized to record scores for this assessment");
    }

    const maxScore = parseFloat(String(assessment.max_score));
    const invalid = scores.find((s) => (s.status ?? "scored") === "scored" && parseFloat(String(s.score)) > maxScore);
    if (invalid) {
      return res.status(400).json({
        success: false,
        message: `Score for student ${invalid.student_id} exceeds max_score (${maxScore})`,
      });
    }

    const studentIds = scores.map((s) => s.student_id);
    const existing = await ManualAssessmentScore.findAll({
      where: { manual_assessment_id: id, student_id: { [Op.in]: studentIds } },
    });
    const existingMap = new Map(existing.map((e) => [e.student_id, e]));

    const toCreate: any[] = [];
    const updatePromises: Promise<any>[] = [];

    for (const { student_id, score, status } of scores) {
      const st = status ?? "scored";
      const value = st === "scored" ? parseFloat(String(score)) : 0;
      const ex = existingMap.get(student_id);
      if (ex) {
        updatePromises.push(ex.update({ score: value, status: st }));
      } else {
        toCreate.push({ manual_assessment_id: id, student_id, score: value, status: st });
      }
    }

    await Promise.all([
      toCreate.length > 0 ? ManualAssessmentScore.bulkCreate(toCreate) : Promise.resolve(),
      ...updatePromises,
    ]);

    res.status(200).json({
      success: true,
      message: `Scores saved for ${scores.length} student(s)`,
      data: { saved: scores.length },
    });
  } catch (error) {
    console.error("upsertScores error:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
};
