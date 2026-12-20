import { noCardIds } from "../services/reportCardStudentsOff";
import { filterActiveMisRows } from "../utils/activeUsers";
import { autoMapNew, withinSeconds } from "../services/formativeAutoMap";
import { aiHelpInput, boolInput } from "../tmcode/ai/learning";
import { syncProjectsForSubmission } from "../tmcode/projects/status";
import { Request, Response } from "express";
import { Assignment, Submission, User } from "../models";
import { sequelize } from "../config/database";
import { Op } from "sequelize";
import fileServer from "../utils/fileServer";
import {
  generateUniqueFilename,
  sanitizeWholeName,
} from "../utils/uploadFilename";
import {
  parseLocalDateTimeToUTC,
  formatUTCToLocal,
  isPastDate,
} from "../utils/dateUtils";
import axios from "axios";
import {
  getMisToken,
  getCurrentTermId,
  handleMisError,
  fetchEnrolledStudents,
} from "../utils/misUtils";
import { getScopedSubjects, studentMayUseCourse } from "../utils/scopedSubjects";
import { assignmentTmcodeSettings } from "./tmcodeAssignments.controller";
import { canManageAssignment } from "../utils/ownership";
import { trackAiModeChange } from "../utils/aiEvents";
import { AI_MODE_VALUES, type AiMode } from "../models/Quiz.model";
import { MARKS_SCOPES, type MarksScope } from "../models/Assignment.model";
import { canGradeAssignment, GRADE_DENIED_MESSAGE } from "../utils/gradingAccess";
import { cancelAssignment, syncAssignment } from "../services/reminderSync";
import {
  isSubmissionValidationError,
  storeSubmissionFile,
  submissionFileError,
} from "../utils/submissionFiles";
import type { IFileSubmission } from "../models/Submission.model";
import { clearInstructorOverviewCache } from "./instructorOverview.controller";
import { assignmentStatusScope, isAssignmentStudentView, termScope } from "../utils/courseItemScope";

const isAiModeValue = (v: unknown): v is AiMode => AI_MODE_VALUES.includes(v as AiMode);

// This controller manages all assignment-related operations, including creation, retrieval, updating, deletion, and submission handling. It also integrates with the NGA MIS to fetch enrolled students and manage assignment visibility based on course enrollment. The controller ensures that only authorized users can perform certain actions (e.g., only instructors can create assignments) and that students can only see and submit assignments for courses they are enrolled in. It also handles file uploads for assignments and submissions, storing metadata in the database and files on disk.
// @desc    Get assignments for a specific course
// @route   GET /api/courses/:courseId/assignments
// @access  Private
export const getCourseAssignments = async (req: Request, res: Response) => {
  try {
    const { courseId } = req.params;

    const isStudent = isAssignmentStudentView(req);

    // Scope to academic term: prefer explicit query param, fall back to current term from JWT
    const termIdParam = req.query.academic_term_id
      ? parseInt(req.query.academic_term_id as string)
      : null;
    const resolvedTermId = termIdParam ?? (await getCurrentTermId(req));

    // Same scope as the course page's tab counter (utils/courseItemScope):
    // students never receive drafts or removed work, not even to filter out.
    const assignments = await Assignment.findAll({
      where: { course_id: courseId, ...termScope(resolvedTermId), ...assignmentStatusScope(req) },
      include: [
        {
          model: User,
          as: "creator",
          attributes: ["id", "first_name", "last_name"],
        },
        {
          model: Submission,
          as: "submissions",
          required: false, // Don't filter out assignments without submissions
          where: isStudent ? { student_id: req.user.id } : {}, // If student, only their submission
          include: [
            {
              model: User,
              as: "student",
              attributes: ["id", "first_name", "last_name", "profile_image"],
            },
          ],
        },
      ],
      attributes: [
        "id",
        "title",
        "description",
        "due_date",
        "max_score",
        "submission_type",
        "status",
        "created_by",
        "ai_mode",
        "ai_help",
        "ai_own_tools",
        "marks_scope",
        "part_of_title",
      ],
      order: [["due_date", "ASC"]],
    });

    res
      .status(200)
      .json({ success: true, count: assignments.length, data: assignments });
  } catch (error) {
    console.error("Get course assignments error:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

export const getAssignments = async (req: Request, res: Response) => {
  try {
    // Cross-course "all assignments" view. Scope to the caller's current
    // academic term AND to the subjects they're allowed to see (admins: all;
    // instructors: assigned; students: enrolled) — previously this returned
    // every assignment in the term regardless of who was asking.
    const termId = await getCurrentTermId(req);
    const termWhere = termId
      ? {
          [Op.or]: [
            { academic_term_id: termId },
            { academic_term_id: null },
          ],
        }
      : {};

    const { scope, subjects } = await getScopedSubjects(req);
    const scopedWhere: any = { ...termWhere };
    if (scope !== "all") {
      const ids = subjects.map((s) => s.id);
      if (ids.length === 0) {
        return res.status(200).json({ success: true, count: 0, data: [] });
      }
      scopedWhere.course_id = { [Op.in]: ids };
    }

    const isStudent = !req.user.permissions?.has("ASSIGNMENTS_VIEW_SUBMISSIONS");
    if (isStudent) {
      scopedWhere.status = { [Op.in]: ["published", "completed"] };
    }

    const assignments = await Assignment.findAll({
      where: scopedWhere,
      include: [
        { model: User, as: "creator", attributes: ["id", "first_name", "last_name"] },
      ],
      order: [["due_date", "ASC"]],
    });
    res
      .status(200)
      .json({ success: true, count: assignments.length, data: assignments });
  } catch (error) {
    console.error("Get assignments error:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// @desc    Assignments grouped by subject, scoped by role, paginated by subject.
//          Backs the redesigned /assignments page.
// @route   GET /api/assignments/grouped
// @access  Private (ASSIGNMENTS_VIEW)
export const getGroupedAssignments = async (req: Request, res: Response) => {
  try {
    const page = Math.max(1, parseInt(String(req.query.page ?? "1"), 10) || 1);
    const pageSize = Math.min(
      24,
      Math.max(1, parseInt(String(req.query.pageSize ?? "8"), 10) || 8),
    );
    const search = String(req.query.search ?? "").trim().toLowerCase();
    const statusFilter = String(req.query.status ?? "").trim();
    const subjectIdParam = req.query.subjectId
      ? Number(req.query.subjectId)
      : null;

    const { scope, subjects } = await getScopedSubjects(req);

    if (scope === "none") {
      return res
        .status(403)
        .json({ success: false, message: "Not authorized to view assignments" });
    }

    let visibleSubjects = subjects;
    if (subjectIdParam != null && !isNaN(subjectIdParam)) {
      visibleSubjects = visibleSubjects.filter((s) => s.id === subjectIdParam);
    }

    const isStudent = !req.user.permissions?.has("ASSIGNMENTS_VIEW_SUBMISSIONS");
    const canManage = req.user.permissions?.has("ASSIGNMENTS_CREATE");

    const termId = await getCurrentTermId(req);
    const termWhere = termId
      ? {
          [Op.or]: [
            { academic_term_id: termId },
            { academic_term_id: null },
          ],
        }
      : {};

    // Status scoping: students only ever see published/completed; managers may
    // filter, and by default see everything except hard-removed unless they ask.
    let statusWhere: any = {};
    if (isStudent) {
      statusWhere = { status: { [Op.in]: ["published", "completed"] } };
    } else if (statusFilter === "part_of") {
      // Marks that are part of another assessment (any live status).
      statusWhere = { marks_scope: "part_of", status: { [Op.ne]: "removed" } };
    } else if (
      ["draft", "published", "completed", "removed"].includes(statusFilter)
    ) {
      statusWhere = { status: statusFilter };
    } else {
      statusWhere = { status: { [Op.ne]: "removed" } };
    }

    // Search keeps a subject if its name/code matches OR it has an assignment
    // whose title matches — so searching a task name doesn't hide its subject.
    if (search) {
      const nameMatch = new Set(
        visibleSubjects
          .filter(
            (s) =>
              s.name.toLowerCase().includes(search) ||
              (s.code ?? "").toLowerCase().includes(search),
          )
          .map((s) => s.id),
      );
      let titleMatch = new Set<number>();
      if (visibleSubjects.length > 0) {
        const rows = (await Assignment.findAll({
          where: {
            course_id: { [Op.in]: visibleSubjects.map((s) => s.id) },
            title: { [Op.like]: `%${search}%` },
            ...termWhere,
            ...statusWhere,
          },
          attributes: ["course_id"],
          group: ["course_id"],
          raw: true,
        })) as any[];
        titleMatch = new Set(rows.map((r) => Number(r.course_id)));
      }
      visibleSubjects = visibleSubjects.filter(
        (s) => nameMatch.has(s.id) || titleMatch.has(s.id),
      );
    }

    // When searching, the assignment lists + counts also narrow to title
    // matches, so a subject section's badge and its rows stay consistent.
    const searchWhere: any = search ? { title: { [Op.like]: `%${search}%` } } : {};

    // Per-subject assignment counts across ALL visible subjects (cheap, for totals
    // + the section badges even on pages we don't hydrate).
    const countRows: Array<{ course_id: number; n: number }> =
      visibleSubjects.length > 0
        ? ((await Assignment.findAll({
            where: {
              course_id: { [Op.in]: visibleSubjects.map((s) => s.id) },
              ...termWhere,
              ...statusWhere,
              ...searchWhere,
            },
            attributes: [
              "course_id",
              [Assignment.sequelize!.fn("COUNT", Assignment.sequelize!.col("id")), "n"],
            ],
            group: ["course_id"],
            raw: true,
          })) as any)
        : [];
    const countBySubject = new Map<number, number>(
      countRows.map((r) => [Number(r.course_id), Number(r.n)]),
    );

    const totalAssignments = [...countBySubject.values()].reduce((a, b) => a + b, 0);
    const totalSubjects = visibleSubjects.length;
    const totalPages = Math.max(1, Math.ceil(totalSubjects / pageSize));
    const pageSubjects = visibleSubjects.slice(
      (page - 1) * pageSize,
      page * pageSize,
    );

    const PER_SUBJECT_CAP = 25;

    const assignmentsBySubject = new Map<number, any[]>();
    // Staff counts leave out the work of students who get no report card this term.
    const noCardLocal = isStudent ? new Set<number>() : (await noCardIds(req)).local;
    if (pageSubjects.length > 0) {
      const rows = await Assignment.findAll({
        where: {
          course_id: { [Op.in]: pageSubjects.map((s) => s.id) },
          ...termWhere,
          ...statusWhere,
          ...searchWhere,
        },
        include: [
          { model: User, as: "creator", attributes: ["id", "first_name", "last_name"] },
          {
            model: Submission,
            as: "submissions",
            required: false,
            where: isStudent ? { student_id: req.user.id } : undefined,
            attributes: ["id", "student_id", "grade", "status"],
          },
        ],
        attributes: [
          "id",
          "title",
          "due_date",
          "max_score",
          "submission_type",
          "status",
          "course_id",
          "created_by",
          "ai_mode",
          "ai_help",
          "ai_own_tools",
          "marks_scope",
          "part_of_title",
        ],
        order: [["due_date", "ASC"]],
      });

      for (const a of rows) {
        const list = assignmentsBySubject.get(a.course_id!) ?? [];
        const subs: any[] = (a as any).submissions ?? [];
        const base = {
          id: a.id,
          title: a.title,
          due_date: a.due_date,
          max_score: a.max_score,
          submission_type: a.submission_type,
          status: a.status,
          ai_mode: a.ai_mode,
          ai_help: a.ai_help ?? null,
          ai_own_tools: !!a.ai_own_tools,
          marks_scope: a.marks_scope ?? "counted",
          part_of_title: a.part_of_title ?? null,
          course_id: a.course_id,
          creator: (a as any).creator ?? null,
          created_by: a.created_by,
          can_manage: canManageAssignment(req.user, a),
        };
        if (isStudent) {
          const mine = subs[0] ?? null;
          list.push({
            ...base,
            my_submission: mine
              ? { status: mine.status, grade: mine.grade ?? null }
              : null,
          });
        } else {
          const counted = subs.filter((s) => !noCardLocal.has(Number(s.student_id)));
          list.push({
            ...base,
            submission_count: counted.length,
            graded_count: counted.filter(
              (s) => s.grade !== null && s.grade !== undefined && s.grade !== "",
            ).length,
          });
        }
        assignmentsBySubject.set(a.course_id!, list);
      }
    }

    const data = pageSubjects.map((s) => {
      const all = assignmentsBySubject.get(s.id) ?? [];
      const capped = all.slice(0, PER_SUBJECT_CAP);
      return {
        subject_id: s.id,
        subject_name: s.name,
        subject_code: s.code,
        assignment_count: countBySubject.get(s.id) ?? all.length,
        published_count: all.filter((a) => a.status === "published").length,
        draft_count: all.filter((a) => a.status === "draft").length,
        has_more: all.length > PER_SUBJECT_CAP,
        assignments: capped,
      };
    });

    return res.status(200).json({
      success: true,
      data: {
        scope,
        can_manage: !!canManage,
        subjects: data,
        // The full scoped subject list (for the subject-filter dropdown)
        all_subjects: subjects.map((s) => ({
          id: s.id,
          name: s.name,
          code: s.code,
        })),
        totals: { subjects: totalSubjects, assignments: totalAssignments },
        pagination: { page, page_size: pageSize, total_pages: totalPages },
      },
    });
  } catch (error) {
    console.error("Get grouped assignments error:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// @desc    Get single assignment
// @route   GET /api/assignments/:id
// @access  Public
export const getAssignment = async (req: Request, res: Response) => {
  try {
    const assignment = await Assignment.findByPk(req.params.id);

    if (!assignment) {
      return res
        .status(404)
        .json({ success: false, message: "Assignment not found" });
    }

    // Students only see work for subjects they are enrolled in; one who
    // already handed in work keeps access to it (their history).
    if (!(await studentMayUseCourse(req, assignment.course_id))) {
      const own = req.user?.id
        ? await Submission.count({ where: { assignment_id: assignment.id, student_id: req.user.id } })
        : 0;
      if (!own) {
        return res.status(403).json({
          success: false,
          message: "This assignment is for a subject you are not enrolled in.",
        });
      }
    }

    // can_manage drives the edit / status controls on the detail page;
    // can_grade the marking controls (any teacher of the subject)
    const canGrade =
      !!req.user?.permissions?.has("SUBMISSIONS_GRADE") &&
      (await canGradeAssignment(req, assignment));
    res.status(200).json({
      success: true,
      data: {
        ...assignment.toJSON(),
        can_manage: canManageAssignment(req.user, assignment),
        can_grade: canGrade,
        // TMCode practical settings (null = not a TMCode assignment)
        tmcode: await assignmentTmcodeSettings(assignment.id),
      },
    });
  } catch (error) {
    console.error("Get assignment error:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// @desc    Create assignment
// @route   POST /api/courses/:courseId/assignments
// @access  Private/Instructor/Admin
export const createAssignment = async (req: Request, res: Response) => {
  try {
    const {
      title,
      description,
      due_date,
      max_score,
      submission_type = "both",
      course_id, // Allow course_id from body for flexibility
      rubric,
      allowed_file_types,
      ai_mode,
      ai_help,
      ai_own_tools,
    } = req.body;

    console.log("Create Assignment Payload debug:", {
      contentType: req.headers["content-type"],
      bodyType: typeof req.body,
      bodyKeys: Object.keys(req.body),
      title,
      due_date,
    });
    const { courseId } = req.params;

    // Handle file uploads
    const attachments = await Promise.all(
      ((req.files as Express.Multer.File[]) || []).map(async (file) => {
        const filename = generateUniqueFilename(
          "assignment",
          file.originalname,
          sanitizeWholeName,
        );
        await fileServer.uploadFile(
          file.buffer,
          `assignments/${filename}`,
        );
        return {
          name: file.originalname,
          url: `/uploads/assignments/${filename}`,
          type: file.mimetype,
          size: file.size,
        };
      }),
    );

    // Use courseId from params or body
    const finalCourseId = courseId || course_id;

    if (!finalCourseId) {
      return res.status(400).json({
        success: false,
        message: "Course ID is required",
      });
    }

    // Convert due_date from local time string to UTC Date object
    let utcDueDate: Date;
    try {
      // Check if due_date is already a Date object (from middleware) or still a string
      if (typeof due_date === "string") {
        let cleanDate = due_date.trim();
        // Append seconds if missing to ensure better compatibility
        if (cleanDate.match(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)) {
          cleanDate += ":00";
        }
        utcDueDate = parseLocalDateTimeToUTC(cleanDate);
      } else if (due_date instanceof Date) {
        utcDueDate = due_date; // Already converted by middleware
      } else {
        console.error("Invalid due_date type:", typeof due_date, due_date);
        throw new Error("Invalid due_date format");
      }
    } catch (error: any) {
      console.error("Date parsing error:", error.message, "Value:", due_date);
      return res.status(400).json({
        success: false,
        message: `Invalid due date format: ${due_date}. Error: ${error.message}`,
      });
    }

    // Validate required fields
    if (!title || !title.trim()) {
      return res.status(400).json({
        success: false,
        message: "Assignment title is required",
      });
    }

    if (!description || !description.trim()) {
      return res.status(400).json({
        success: false,
        message: "Assignment description is required",
      });
    }

    if (!utcDueDate) {
      return res.status(400).json({
        success: false,
        message: "Due date is required",
      });
    }

    // New assignments should ideally have a future due date
    if (utcDueDate <= new Date()) {
      return res.status(400).json({
        success: false,
        message: "Due date must be in the future for new assignments",
      });
    }

    const parsedMaxScore = parseFloat(max_score);
    if (
      max_score === undefined ||
      max_score === null ||
      isNaN(parsedMaxScore) ||
      parsedMaxScore <= 0
    ) {
      return res.status(400).json({
        success: false,
        message: "A positive maximum score is required",
      });
    }

    // Validate submission_type
    const validSubmissionTypes = ["file", "text", "both", "project"];
    if (!validSubmissionTypes.includes(submission_type)) {
      return res.status(400).json({
        success: false,
        message: `Invalid submission type. Must be one of: ${validSubmissionTypes.join(
          ", ",
        )}`,
      });
    }

    const marks = marksScopeInput(req.body);
    if (typeof marks === "string") {
      return res.status(400).json({ success: false, message: marks, errors: [{ field: "marks_scope", message: marks }] });
    }

    // AI for students working on it (multipart: validated here, not by zod)
    if (ai_mode !== undefined && ai_mode !== "" && !isAiModeValue(ai_mode)) {
      return res.status(400).json({
        success: false,
        message: `Invalid AI mode. Must be one of: ${AI_MODE_VALUES.join(", ")}`,
        errors: [{ field: "ai_mode", message: `Must be one of: ${AI_MODE_VALUES.join(", ")}` }],
      });
    }

    // Parse and validate rubric
    let parsedRubric = [];
    if (rubric) {
      try {
        parsedRubric = typeof rubric === "string" ? JSON.parse(rubric) : rubric;
        if (!Array.isArray(parsedRubric)) throw new Error();

        let rubricTotal = 0;
        for (const item of parsedRubric) {
          if (
            !item.criteria ||
            !item.criteria.trim() ||
            !item.max_score ||
            isNaN(parseFloat(item.max_score))
          ) {
            return res.status(400).json({
              success: false,
              message: "All rubric criteria must have a name and a valid score",
            });
          }
          rubricTotal += parseFloat(item.max_score);
        }

        // Ensure rubric total doesn't exceed max_score (optional, but good for consistency)
        if (rubricTotal > parsedMaxScore + 0.01) {
          // Allowance for floating point
          return res.status(400).json({
            success: false,
            message: `Sum of rubric scores (${rubricTotal}) cannot exceed assignment max score (${parsedMaxScore})`,
          });
        }
      } catch (e) {
        return res.status(400).json({
          success: false,
          message: "Invalid rubric data format",
        });
      }
    }

    const academicTermId = await getCurrentTermId(req);

    const assignment = await Assignment.create({
      title: title.trim(),
      description: description.trim(),
      due_date: utcDueDate,
      max_score: parsedMaxScore,
      course_id: parseInt(finalCourseId),
      academic_term_id: academicTermId ?? null,
      submission_type,
      ai_mode: isAiModeValue(ai_mode) ? ai_mode : "off",
      ai_help: aiHelpInput(ai_help) ?? null,
      ai_own_tools: boolInput(ai_own_tools) ?? false,
      ...(marks ?? {}),
      created_by: req.user.id,
      attachments,
      rubric: parsedRubric,
      allowed_file_types: (() => {
        if (!allowed_file_types) return null;
        let types: string[] = [];
        if (typeof allowed_file_types === "string") {
          try {
            types = JSON.parse(allowed_file_types);
          } catch (e) {
            types = allowed_file_types
              .split(",")
              .map((t: string) => t.trim().toLowerCase())
              .filter((t: string) => t !== "");
          }
        } else {
          types = allowed_file_types;
        }
        return types.length > 0 ? types : null;
      })(),
    } as any);

    // Fire-and-forget: push the due-date reminder to the MIS Reminder Hub.
    void syncAssignment(assignment.id);
    if (assignment.ai_mode !== "off") trackAiModeChange(req, "assignment", assignment, null, assignment.ai_mode);

    // Its report card category: an end-of-term exam -> CA (EOT on a Normal card);
    // on a TVET card other work counts as FA until a teacher maps it elsewhere.
    const autoMapped = await withinSeconds(
      autoMapNew(req, {
        kind: "assignment",
        id: assignment.id,
        title: assignment.title,
        subject_id: Number(assignment.course_id),
        academic_term_id: assignment.academic_term_id ?? null,
        part_of: (assignment as any).marks_scope === "part_of",
      }),
      3,
      null,
    );

    res.status(201).json({
      success: true,
      message: "Assignment created successfully",
      data: assignment,
      report_card_category: autoMapped,
    });
  } catch (error: any) {
    console.error("Create assignment error:", error);

    // Handle Sequelize validation errors
    if (error?.name === "SequelizeValidationError") {
      const messages = error.errors?.map((err: any) => err.message) || [
        "Validation error",
      ];
      return res.status(400).json({
        success: false,
        message: messages.join(", "),
      });
    }

    // Handle Sequelize unique constraint errors
    if (error?.name === "SequelizeUniqueConstraintError") {
      return res.status(400).json({
        success: false,
        message: "An assignment with this title already exists in this course",
      });
    }

    res.status(500).json({
      success: false,
      message: "Failed to create assignment. Please try again.",
    });
  }
};

// @desc    Update assignment
// @route   PUT /api/assignments/:id
// @access  Private/Instructor/Admin (must be course instructor)
export const updateAssignment = async (req: Request, res: Response) => {
  try {
    const {
      title,
      description,
      due_date,
      max_score,
      submission_type,
      allowed_file_types,
      rubric,
      status,
      ai_mode,
      ai_help,
      ai_own_tools,
      existing_attachments, // JSON string of existing attachments to keep
    } = req.body;

    const assignment = await Assignment.findByPk(req.params.id);

    if (!assignment) {
      return res
        .status(404)
        .json({ success: false, message: "Assignment not found" });
    }

    // Handle attachments
    let updatedAttachments = assignment.attachments || [];

    // If existing_attachments is provided, parse it and use it as the base
    // This allows removing files by sending a filtered list
    if (existing_attachments) {
      try {
        const retainedAttachments = JSON.parse(existing_attachments);

        // Identify files to remove (present in DB but not in retained list)
        // We compare by URL as it's unique enough for this purpose
        const filesToRemove = updatedAttachments.filter(
          (oldAtt) =>
            !retainedAttachments.some(
              (newAtt: any) => newAtt.url === oldAtt.url,
            ),
        );

        // Delete removed files from the file-server
        for (const file of filesToRemove) {
          try {
            // Extract filename from URL (e.g., /uploads/assignments/filename.ext)
            const filename = file.url.split("/").pop();
            if (filename) {
              await fileServer.deleteFile(`assignments/${filename}`);
              console.log(`Deleted file: assignments/${filename}`);
            }
          } catch (err) {
            console.error(
              `Failed to delete file ${file.name}:`,
              (err as Error).message,
            );
          }
        }

        // Set valid attachments to the retained list (ensuring they match known structure)
        updatedAttachments = retainedAttachments;
      } catch (e) {
        console.error("Error parsing existing_attachments:", e);
      }
    }

    // Add new files
    if (req.files && Array.isArray(req.files) && req.files.length > 0) {
      const newAttachments = await Promise.all(
        (req.files as Express.Multer.File[]).map(async (file) => {
          const filename = generateUniqueFilename(
            "assignment",
            file.originalname,
            sanitizeWholeName,
          );
          await fileServer.uploadFile(file.buffer, `assignments/${filename}`);
          return {
            name: file.originalname,
            url: `/uploads/assignments/${filename}`,
            type: file.mimetype,
            size: file.size,
          };
        }),
      );
      updatedAttachments = [...updatedAttachments, ...newAttachments];
    }

    // Update attachments if changed
    assignment.attachments = updatedAttachments;

    // Update fields if provided
    if (title !== undefined) assignment.title = title;
    if (description !== undefined) assignment.description = description;
    if (due_date !== undefined) {
      // Convert due_date from local time string to UTC Date object
      try {
        // Check if due_date is already a Date object (from middleware) or still a string
        if (typeof due_date === "string") {
          let cleanDate = due_date.trim();
          if (cleanDate.match(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)) {
            cleanDate += ":00";
          }
          assignment.due_date = parseLocalDateTimeToUTC(cleanDate);
        } else if (due_date instanceof Date) {
          assignment.due_date = due_date; // Already converted by middleware
        } else {
          // If it's something else/invalid
          console.error(
            "Invalid due_date type in update:",
            typeof due_date,
            due_date,
          );
          throw new Error("Invalid due_date format");
        }
      } catch (error: any) {
        console.error(
          "Date parsing error in update:",
          error.message,
          "Value:",
          due_date,
        );
        return res.status(400).json({
          success: false,
          message: `Invalid due date format: ${due_date}. Please use YYYY-MM-DDTHH:mm format.`,
        });
      }
    }
    if (max_score !== undefined) {
      const parsedMax = parseFloat(max_score);
      if (isNaN(parsedMax) || parsedMax <= 0) {
        return res.status(400).json({
          success: false,
          message: "A positive maximum score is required",
        });
      }
      assignment.max_score = parsedMax;
    }

    if (submission_type !== undefined) {
      const validTypes = ["file", "text", "both", "project"];
      if (!validTypes.includes(submission_type)) {
        return res.status(400).json({
          success: false,
          message: "Invalid submission type",
        });
      }
      assignment.submission_type = submission_type;
    }

    if (allowed_file_types !== undefined) {
      if (typeof allowed_file_types === "string") {
        try {
          const parsed = JSON.parse(allowed_file_types);
          assignment.allowed_file_types =
            Array.isArray(parsed) && parsed.length > 0 ? parsed : null;
        } catch (e) {
          const types = allowed_file_types
            .split(",")
            .map((t: string) => t.trim().toLowerCase())
            .filter((t: string) => t !== "");
          assignment.allowed_file_types = types.length > 0 ? types : null;
        }
      } else {
        assignment.allowed_file_types =
          Array.isArray(allowed_file_types) && allowed_file_types.length > 0
            ? allowed_file_types
            : null;
      }
    }

    if (rubric !== undefined) {
      try {
        const parsed = typeof rubric === "string" ? JSON.parse(rubric) : rubric;
        if (!Array.isArray(parsed)) throw new Error();

        let rubricTotal = 0;
        for (const item of parsed) {
          if (
            !item.criteria ||
            !item.criteria.trim() ||
            !item.max_score ||
            isNaN(parseFloat(item.max_score))
          ) {
            return res.status(400).json({
              success: false,
              message: "All rubric criteria must have a name and a valid score",
            });
          }
          rubricTotal += parseFloat(item.max_score);
        }

        const currentMaxScore = assignment.max_score;
        if (rubricTotal > currentMaxScore + 0.01) {
          return res.status(400).json({
            success: false,
            message: `Sum of rubric scores (${rubricTotal}) cannot exceed assignment max score (${currentMaxScore})`,
          });
        }
        assignment.rubric = parsed;
      } catch (e) {
        return res.status(400).json({
          success: false,
          message: "Invalid rubric data format",
        });
      }
    }

    // isCourseInstructor (route): only the creator or ASSIGNMENTS_MANAGE_ANY gets here.
    const previousAiMode = assignment.ai_mode;
    if (ai_mode !== undefined && ai_mode !== "") {
      if (!isAiModeValue(ai_mode)) {
        return res.status(400).json({
          success: false,
          message: `Invalid AI mode. Must be one of: ${AI_MODE_VALUES.join(", ")}`,
          errors: [{ field: "ai_mode", message: `Must be one of: ${AI_MODE_VALUES.join(", ")}` }],
        });
      }
      assignment.ai_mode = ai_mode;
    }
    const help = aiHelpInput(ai_help);
    if (help !== undefined) assignment.ai_help = help;
    const ownTools = boolInput(ai_own_tools);
    if (ownTools !== undefined) assignment.ai_own_tools = ownTools;

    const marks = marksScopeInput(req.body);
    if (typeof marks === "string") {
      return res.status(400).json({ success: false, message: marks, errors: [{ field: "marks_scope", message: marks }] });
    }
    if (marks) {
      assignment.marks_scope = marks.marks_scope;
      assignment.part_of_title = marks.part_of_title;
    }

    if (status !== undefined) {
      const validStatuses = ["draft", "published", "completed", "removed"];
      if (!validStatuses.includes(status)) {
        return res.status(400).json({
          success: false,
          message: `Invalid status. Must be one of: ${validStatuses.join(
            ", ",
          )}`,
        });
      }
      assignment.status = status;
    }

    await assignment.save();
    if (marks) clearInstructorOverviewCache();
    void syncAssignment(assignment.id);
    trackAiModeChange(req, "assignment", assignment, previousAiMode, assignment.ai_mode);

    // Fetch updated assignment with course info
    const updatedAssignment = await Assignment.findByPk(req.params.id);

    res.status(200).json({ success: true, data: updatedAssignment });
  } catch (error) {
    console.error("Update assignment error:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// @desc    Delete assignment
// @route   DELETE /api/assignments/:id
// @access  Private/Instructor/Admin
export const deleteAssignment = async (req: Request, res: Response) => {
  try {
    const assignment = await Assignment.findByPk(req.params.id);

    if (!assignment) {
      return res
        .status(404)
        .json({ success: false, message: "Assignment not found" });
    }

    await assignment.destroy();
    void cancelAssignment(assignment.id);

    res.status(200).json({ success: true, data: {} });
  } catch (error) {
    console.error("Delete assignment error:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// @desc    Publish assignment
// @route   PUT /api/assignments/:id/publish
// @access  Private/Instructor/Admin
export const publishAssignment = async (req: Request, res: Response) => {
  try {
    const assignment = await Assignment.findByPk(req.params.id);

    if (!assignment) {
      return res
        .status(404)
        .json({ success: false, message: "Assignment not found" });
    }

    // Assignment is already published by default, just return success
    res.status(200).json({ success: true, data: assignment });
  } catch (error) {
    console.error("Publish assignment error:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// @desc    Get assignment submissions
// @route   GET /api/assignments/:id/submissions
// @access  Private - Students (own submission only), Instructors/Admins (all submissions)
export const getAssignmentSubmissions = async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid assignment ID" });
    }
    const assignment = await Assignment.findByPk(id);

    if (!assignment) {
      return res
        .status(404)
        .json({ success: false, message: "Assignment not found" });
    }

    // Get all existing submissions for this assignment
    const existingSubmissions = await Submission.findAll({
      where: {
        assignment_id: req.params.id,
      },
      include: [
        {
          model: User,
          as: "student",
          attributes: [
            "id",
            "first_name",
            "last_name",
            "email",
            "profile_image",
            "mis_user_id",
            // History stays; the status lets the UI badge inactive students.
            "mis_status",
          ],
        },
        {
          model: User,
          as: "submittedByUser",
          attributes: ["id", "first_name", "last_name", "email"],
          required: false,
        },
      ],
    });

    // Return only the caller's own submission unless they hold the
    // broader "view all submissions" permission.
    const canViewAll = req.user.permissions?.has(
      "ASSIGNMENTS_VIEW_SUBMISSIONS",
    );

    if (!canViewAll) {
      const userSubmission = existingSubmissions.find(
        (submission) => String(submission.student_id) === String(req.user.id),
      );

      return res.status(200).json({
        success: true,
        count: userSubmission ? 1 : 0,
        data: userSubmission ? [userSubmission] : [],
      });
    }

    // For instructors and admins, get all enrolled students and create comprehensive submission list
    const token = getMisToken(req);

    if (!token) {
      return res.status(401).json({
        success: false,
        message: "MIS authentication required",
      });
    }

    // The subject roster for the assignment's own term. MIS puts a student on
    // it only with an ACTIVE enrollment in a class group the subject is taught
    // to. Admins get it from the subject roster; teachers (403 there) fall back
    // to their own students in this subject. Inactive students are left out.
    const termId = assignment.academic_term_id ?? (await getCurrentTermId(req));
    // A student who gets no report card this term is not expected to have a
    // mark: not listed, and not counted as missing.
    const noCard = (await noCardIds(req)).mis;
    const enrolledStudents: any[] = (
      assignment.course_id ? await fetchEnrolledStudents(token, assignment.course_id, termId) : []
    ).filter((st: any) => !noCard.has(Number(st.user_id ?? st.id ?? st.student_id ?? st.userId)));
    const rosterMisIds = new Set(
      enrolledStudents.map((st: any) =>
        String(st.user_id ?? st.id ?? st.student_id ?? st.userId),
      ),
    );

    // Only enrolled students' work is listed (2026-11-22: students moved to
    // another class kept a stale enrollment, submitted, and showed up here).
    // Kept regardless: inactive students' history, and anything we cannot
    // place (no MIS id). An empty roster means MIS could not be read or the
    // subject has no students -- then nothing is hidden rather than
    // everything.
    const onRoster = (s: any) => {
      const st = s.student;
      if (!rosterMisIds.size || !st?.mis_user_id) return true;
      if (st.mis_status && st.mis_status !== "ACTIVE") return true;
      return rosterMisIds.has(String(st.mis_user_id));
    };
    const listedSubmissions = existingSubmissions.filter(onRoster);

    // Create a set of MIS user IDs from existing submissions for quick lookup
    const existingStudentMisIds = new Set();
    existingSubmissions.forEach((s: any) => {
      if (s.student?.mis_user_id) {
        existingStudentMisIds.add(String(s.student.mis_user_id));
      }
    });

    // Start with the enrolled students' submissions from our database
    const allSubmissions: any[] = [...listedSubmissions];

    // Add placeholders ONLY for students from MIS who haven't submitted yet
    enrolledStudents.forEach((student: any) => {
      const misId = String(
        student.id || student.user_id || student.student_id || student.userId,
      );

      if (!existingStudentMisIds.has(misId)) {
        // Student hasn't submitted - create a placeholder submission object
        // Use 'any' cast to satisfy TypeScript for non-DB placeholder object
        const placeholder: any = {
          id: null,
          assignment_id: parseInt(req.params.id),
          student_id: null, // We don't have a local ID yet
          status: "pending",
          submitted_at: null,
          text_submission: null,
          file_submissions: null,
          grade: null,
          feedback: null,
          resubmissions: null,
          is_late: false,
          comments: null,
          createdAt: null,
          updatedAt: null,
          student: {
            id: misId,
            first_name: student.first_name || student.firstName,
            last_name: student.last_name || student.lastName,
            email: student.email,
            profile_image: student.profile_image || student.profileImage,
          },
          // Add a flag to indicate this is a placeholder for non-submitters
          _isPlaceholder: true,
        };
        allSubmissions.push(placeholder);
      }
    });

    res.status(200).json({
      success: true,
      count: allSubmissions.length,
      data: allSubmissions,
    });
  } catch (error) {
    console.error("Get assignment submissions error:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// @desc    Get enrolled assignments for student
// @route   GET /api/assignments/enrolled
// @access  Private/Student
export const getEnrolledAssignments = async (req: Request, res: Response) => {
  try {
    // Check if user is authenticated and is a student
    if (!req.user) {
      return res
        .status(401)
        .json({ success: false, message: "Not authenticated" });
    }

    if (!req.user.permissions?.has("ASSIGNMENTS_VIEW")) {
      return res
        .status(403)
        .json({ success: false, message: "Access denied." });
    }

    // Scope to current academic term
    const enrolledTermId = await getCurrentTermId(req);
    const enrolledTermWhere = enrolledTermId
      ? {
          [Op.or]: [
            { academic_term_id: enrolledTermId },
            { academic_term_id: null },
          ],
        }
      : {};

    // Scope to the subjects the student is actually enrolled in — previously
    // this returned every published assignment in the term, school-wide.
    const { subjects } = await getScopedSubjects(req);
    const enrolledSubjectIds = subjects.map((s) => s.id);
    if (enrolledSubjectIds.length === 0) {
      return res.status(200).json({ success: true, count: 0, data: [] });
    }

    const assignments = await Assignment.findAll({
      where: {
        status: "published",
        course_id: { [Op.in]: enrolledSubjectIds },
        ...enrolledTermWhere,
      },
      include: [
        {
          model: User,
          as: "creator",
          attributes: ["id", "first_name", "last_name"],
        },
        {
          model: Submission,
          required: false,
          where: { student_id: req.user.id },
        },
      ],
      order: [["due_date", "ASC"]],
    });

    res.status(200).json({
      success: true,
      count: assignments.length,
      data: assignments,
    });
  } catch (error) {
    console.error("Get enrolled assignments error:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// @desc    Update assignment status
// @route   PATCH /api/assignments/:id/status
// @access  Private/Instructor/Admin
export const updateAssignmentStatus = async (req: Request, res: Response) => {
  try {
    const { status } = req.body;
    const { id } = req.params;

    // Validate status
    const validStatuses = ["draft", "published", "completed", "removed"];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Invalid status. Must be one of: ${validStatuses.join(", ")}`,
      });
    }

    const assignment = await Assignment.findByPk(id);

    if (!assignment) {
      return res
        .status(404)
        .json({ success: false, message: "Assignment not found" });
    }

    // Update the status
    assignment.status = status;
    await assignment.save();
    // Published -> send the due reminder; draft/completed/removed -> cancel it.
    void syncAssignment(assignment.id);

    res.status(200).json({ success: true, data: assignment });
  } catch (error) {
    console.error("Update assignment status error:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
};
// @desc    Submit assignment
// @route   POST /api/assignments/:id/submit
// @access  Private/Student
export const submitAssignment = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    // 1. Check if user is authenticated and is a student
    if (!req.user) {
      return res
        .status(401)
        .json({ success: false, message: "Authentication required" });
    }

    if (!req.user.permissions?.has("SUBMISSIONS_CREATE")) {
      return res.status(403).json({
        success: false,
        message: "Not authorized to submit assignments",
      });
    }

    // 2. Check if assignment exists
    const assignment = await Assignment.findByPk(id);
    if (!assignment) {
      return res
        .status(404)
        .json({ success: false, message: "Assignment not found" });
    }

    // 3. Check if assignment is published
    if (assignment.status !== "published") {
      return res.status(400).json({
        success: false,
        message: "Assignment is not published. Cannot submit.",
      });
    }

    // 4. Only students enrolled in the subject (taught to their class) may
    //    hand in work for it.
    if (!(await studentMayUseCourse(req, assignment.course_id))) {
      return res.status(403).json({
        success: false,
        message: "You are not enrolled in this subject, so you cannot submit this assignment.",
      });
    }

    // 5. Allow late submissions — deadline passed submissions are accepted but marked is_late

    // 6. Check if student has already submitted
    const existingSubmission = await Submission.findOne({
      where: {
        assignment_id: id,
        student_id: req.user.id,
      },
    });

    if (existingSubmission) {
      return res.status(400).json({
        success: false,
        message:
          "You have already submitted this assignment. Multiple submissions are not allowed.",
      });
    }

    // 7. Validate submission content -- before anything is uploaded, so a
    // rejected submission never leaves an orphan file on the file-server.
    // (multer runs memoryStorage: req.file has a buffer, never a path.)
    const text_submission =
      typeof req.body.text_submission === "string" ? req.body.text_submission.trim() : "";
    const file = (req as any).file as Express.Multer.File | undefined;
    const submissionType = assignment.submission_type;

    if (!text_submission && !file) {
      return res.status(400).json({
        success: false,
        message: "Please provide either text submission or file submission.",
      });
    }
    if ((submissionType === "text" || submissionType === "both") && !text_submission) {
      return res.status(400).json({ success: false, message: "Please write your text submission." });
    }
    if ((submissionType === "file" || submissionType === "both") && !file) {
      return res.status(400).json({ success: false, message: "Please attach your submission file." });
    }
    if (file) {
      const fileError = submissionFileError(file, assignment.allowed_file_types);
      if (fileError) return res.status(400).json({ success: false, message: fileError });
    }

    // 8. Store the file on the shared file-server
    let stored: IFileSubmission | null = null;
    if (file) {
      try {
        stored = await storeSubmissionFile(file);
      } catch (uploadError) {
        console.error("Submit assignment: file upload failed:", uploadError);
        return res.status(502).json({
          success: false,
          message: "Your file could not be saved right now. Please try again in a moment.",
        });
      }
    }

    let submission: Submission;
    try {
      submission = await Submission.create({
        assignment_id: parseInt(id),
        student_id: req.user.id,
        text_submission: text_submission || null,
        file_submissions: stored ? [stored] : null,
        status: "submitted",
        submitted_at: new Date(),
        is_late: isPastDate(assignment.due_date),
      });
    } catch (createError) {
      if (stored) fileServer.deleteFile(stored.path).catch(() => undefined);
      throw createError;
    }

    // Teachers' dashboard + notification bell ("new submissions") read a
    // 60 s cache; drop it so the new submission shows on their next poll.
    clearInstructorOverviewCache();

    res.status(201).json({
      success: true,
      message: "Assignment submitted successfully",
      data: submission,
    });
  } catch (error: any) {
    if (isSubmissionValidationError(error)) {
      return res.status(400).json({ success: false, message: error.message });
    }
    if (error?.name === "SequelizeUniqueConstraintError") {
      return res.status(409).json({
        success: false,
        message: "You have already submitted this assignment. Multiple submissions are not allowed.",
      });
    }
    console.error("Submit assignment error:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

/**
 * The marks status from a create/update body (JSON or multipart). Undefined:
 * not sent; an error string: invalid. "counted" clears the part-of title.
 */
export function marksScopeInput(body: any): { marks_scope: MarksScope; part_of_title: string | null } | undefined | string {
  const raw = body?.marks_scope;
  if (raw === undefined || raw === "") return undefined;
  if (!MARKS_SCOPES.includes(raw)) return `Marks status must be one of: ${MARKS_SCOPES.join(", ")}`;
  const title = typeof body?.part_of_title === "string" ? body.part_of_title.trim() : "";
  if (title.length > 255) return "What it is part of must be 255 characters or fewer";
  return { marks_scope: raw, part_of_title: raw === "part_of" && title ? title : null };
}

// @desc    Change only the marks status: counted, or part of another assessment
//          (its marks then stay out of dashboards, rankings and reports).
// @route   PATCH /api/assignments/:id/marks-scope
// @access  Private (ASSIGNMENTS_EDIT + creator / MANAGE_ANY)
export const updateAssignmentMarksScope = async (req: Request, res: Response) => {
  try {
    const input = marksScopeInput(req.body);
    if (input === undefined || typeof input === "string") {
      const message = input ?? `Marks status must be one of: ${MARKS_SCOPES.join(", ")}`;
      return res.status(400).json({ success: false, message, errors: [{ field: "marks_scope", message }] });
    }
    const assignment = await Assignment.findByPk(req.params.id);
    if (!assignment) return res.status(404).json({ success: false, message: "Assignment not found" });
    await assignment.update(input);
    clearInstructorOverviewCache();
    res.status(200).json({
      success: true,
      data: { id: assignment.id, marks_scope: assignment.marks_scope, part_of_title: assignment.part_of_title },
    });
  } catch (error) {
    console.error("Update assignment marks status error:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// @desc    Grade a student who has not submitted (create a graded submission)
// @route   POST /api/assignments/:assignmentId/grade-student
// @access  Private (instructor, admin)
export const gradeUnsubmittedStudent = async (req: Request, res: Response) => {
  try {
    const { assignmentId } = req.params;
    const { student_mis_id, student_email, score, feedback, rubric_scores } =
      req.body;

    const assignment = await Assignment.findByPk(assignmentId);
    if (!assignment) {
      return res
        .status(404)
        .json({ success: false, message: "Assignment not found" });
    }

    if (!(await canGradeAssignment(req, assignment))) {
      return res.status(403).json({
        success: false,
        message: GRADE_DENIED_MESSAGE,
      });
    }

    const maxScore = parseFloat(String(assignment.max_score));
    const numScore = parseFloat(String(score));
    if (isNaN(numScore) || numScore < 0 || numScore > maxScore) {
      return res.status(400).json({
        success: false,
        message: `Score must be between 0 and ${maxScore}`,
      });
    }

    // Find the local student user
    let student: any = null;
    if (student_mis_id) {
      student = await User.findOne({ where: { mis_user_id: student_mis_id } });
    }
    if (!student && student_email) {
      student = await User.findOne({ where: { email: student_email } });
    }
    if (!student) {
      return res.status(404).json({
        success: false,
        message:
          "Student not found in the system. They may not have logged in yet.",
      });
    }

    // Check for an existing submission
    let submission = await Submission.findOne({
      where: { assignment_id: assignmentId, student_id: student.id },
    });

    const gradeString = `${numScore}/${maxScore}`;

    const instructorId = (req as any).user?.id || null;
    const userAttrs = [
      "id",
      "first_name",
      "last_name",
      "email",
      "profile_image",
      "mis_user_id",
    ];

    if (submission) {
      // Update existing submission, also record who submitted on behalf if not already set
      const updateData: any = {
        grade: gradeString,
        status: "graded",
        feedback: feedback || submission.feedback,
        rubric_scores: rubric_scores || null,
      };
      if (!submission.submitted_by && instructorId) {
        updateData.submitted_by = instructorId;
      }
      await Submission.update(updateData, { where: { id: submission.id } });
      submission = (await Submission.findByPk(submission.id, {
        include: [
          { model: User, as: "student", attributes: userAttrs },
          { model: User, as: "submittedByUser", attributes: userAttrs },
        ],
      })) as any;
    } else {
      // Create a new graded submission on behalf of the student
      submission = await Submission.create({
        assignment_id: parseInt(assignmentId),
        student_id: student.id,
        submitted_by: instructorId,
        text_submission: null,
        file_submissions: null,
        status: "graded" as any,
        submitted_at: new Date(),
        is_late: isPastDate(assignment.due_date),
        grade: gradeString,
        feedback: feedback || null,
        rubric_scores: rubric_scores || null,
      });
      submission = (await Submission.findByPk((submission as any).id, {
        include: [
          { model: User, as: "student", attributes: userAttrs },
          { model: User, as: "submittedByUser", attributes: userAttrs },
        ],
      })) as any;
    }

    // A TMCode project linked to this assignment is now graded (and locked).
    await syncProjectsForSubmission(Number(assignmentId), Number(student.id), Number(req.user?.id) || null);

    res.status(200).json({ success: true, data: submission });
  } catch (error) {
    console.error("Grade unsubmitted student error:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// @desc    Delete student's own submission
// @route   DELETE /api/submissions/:id
// @access  Private/Student (own submission only)
export const deleteSubmission = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    // Check if submission exists and belongs to the authenticated student
    const submission = await Submission.findByPk(id);

    if (!submission) {
      return res
        .status(404)
        .json({ success: false, message: "Submission not found" });
    }

    // Ensure only the student who submitted can delete their own submission
    if (submission.student_id !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: "You can only delete your own submissions",
      });
    }

    // Check if assignment is still open for submissions
    const assignment = await Assignment.findByPk(submission.assignment_id);
    if (!assignment) {
      return res
        .status(404)
        .json({ success: false, message: "Assignment not found" });
    }

    const now = new Date();
    if (isPastDate(assignment.due_date)) {
      return res.status(400).json({
        success: false,
        message: "Cannot delete submission after the due date",
      });
    }

    // Delete the submission
    await submission.destroy();

    res.status(200).json({
      success: true,
      message: "Submission deleted successfully",
      data: {},
    });
  } catch (error) {
    console.error("Delete submission error:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
};
