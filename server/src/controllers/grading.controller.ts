import { noCardIds } from "../services/reportCardStudentsOff";
import { activeUserWhere, filterActiveMisRows } from "../utils/activeUsers";
import { Request, Response } from "express";
import {
  QuizSubmission,
  QuizAttempt,
  Quiz,
  User,
  QuizQuestion,
  QuestionBank,
} from "../models";
import { getQuestionBankInclude } from "../utils/quizUtils";
import { Op, Transaction } from "sequelize";
import { sequelize } from "../config/database";
import { AdvancedQuizGrader } from "../utils/quizGrader";
import axios from "axios";
import { getMisToken, resolveAcademicTermId } from "../utils/misUtils";
import { isPassed } from "../utils/quizStudentView";
import { canGradeQuiz, GRADE_DENIED_MESSAGE } from "../utils/gradingAccess";
import { namesFromMis } from "../utils/names";

// @desc    Get pending submissions for grading
// @route   GET /api/quiz-submissions/pending
// @access  Private/Instructor/Admin
export const getPendingSubmissions = async (req: Request, res: Response) => {
  try {
    const { courseId } = req.query;

    let whereClause: any = {
      grade_status: "pending",
      status: "completed",
    };

    // If courseId is provided, filter by course
    if (courseId) {
      whereClause["$quiz.course_id$"] = courseId;
    }

    const submissions = await QuizSubmission.findAll({
      where: whereClause,
      include: [
        {
          model: Quiz,
          as: "quiz",
          /* include: [
            {
              model: Course,
              as: "course",
              attributes: ["id", "title", "code"],
            },
          ], */
        },
        {
          model: User,
          as: "submissionStudent",
          attributes: [
            "id",
            "first_name",
            "last_name",
            "email",
            "profile_image",
          ],
        },
      ],
      order: [["completed_at", "ASC"]],
    });

    res.status(200).json({
      success: true,
      count: submissions.length,
      data: submissions.map((submission) => ({
        submission_id: submission.id,
        quiz_id: submission.quiz_id,
        quiz_title: submission.quiz?.title,
        course_name: (submission.quiz as any)?.course?.title, // Legacy support
        course_code: (submission.quiz as any)?.course?.code, // Legacy support
        student_name: submission.student?.full_name,
        student_email: submission.student?.email,
        attempt_number: submission.attempt_number,
        current_score: submission.total_score,
        max_score: submission.max_score,
        percentage: submission.percentage,
        time_taken: submission.time_taken,
        completed_at: submission.completed_at,
      })),
    });
  } catch (error) {
    console.error("Get pending submissions error:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// @desc    Get submission details for grading
// @route   GET /api/quiz-submissions/:submissionId/grade
// @access  Private/Instructor/Admin
export const getSubmissionForGrading = async (req: Request, res: Response) => {
  try {
    const { submissionId } = req.params;

    const submission = await QuizSubmission.findByPk(submissionId, {
      include: [
        {
          model: Quiz,
          as: "quiz",
          include: [
            {
              model: QuizQuestion,
              as: "questions",
              include: [
                {
                  model: QuestionBank,
                  as: "questionBank",
                },
              ],
              order: [["order", "ASC"]],
            },
            /* {
              model: Course,
              as: "course",
              attributes: ["id", "title", "code"],
            }, */
          ],
        },
        {
          model: User,
          as: "submissionStudent",
          attributes: [
            "id",
            "first_name",
            "last_name",
            "email",
            "profile_image",
          ],
        },
        {
          model: QuizAttempt,
          as: "attempts",
          include: [
            {
              model: QuizQuestion,
              as: "attemptQuestion",
              include: [
                {
                  model: QuestionBank,
                  as: "questionBank",
                  attributes: [
                    "question_text",
                    "question_type",
                    "question_data",
                    "correct_answer",
                    "explanation",
                  ],
                },
              ],
            },
          ],
        },
      ],
    });

    if (!submission) {
      return res
        .status(404)
        .json({ success: false, message: "Submission not found" });
    }

    const quiz = submission.quiz;

    // Check authorization - only instructors or admins (students cannot grade)
    if (
      !req.user.permissions?.has("QUIZZES_GRADE")
    ) {
      return res.status(403).json({
        success: false,
        message: "Not authorized to grade this submission",
      });
    }

    const questions = quiz?.questions || [];
    const attempts = submission.attempts || [];

    // Organize attempts by question
    const attemptsByQuestion: Record<number, any> = {};
    attempts.forEach((attempt) => {
      attemptsByQuestion[attempt.question_id] = attempt;
    });

    res.status(200).json({
      success: true,
      data: {
        submission_id: submission.id,
        quiz_id: submission.quiz_id,
        quiz_title: quiz?.title,
        quiz_type: quiz?.type,
        course_name: (quiz as any)?.course?.title,
        student_id: submission.student_id,
        student_name: (submission as any).submissionStudent?.full_name,
        student_email: (submission as any).submissionStudent?.email,
        attempt_number: submission.attempt_number,
        started_at: submission.started_at,
        completed_at: submission.completed_at,
        time_taken: submission.time_taken,
        current_score: submission.total_score,
        max_score: submission.max_score,
        percentage: submission.percentage,
        passed: submission.passed,
        // Any teacher of the quiz's subject grades (plus its creator / a super admin).
        can_grade: await canGradeQuiz(req, quiz),
        questions: questions.map((question) => {
          // Use the grader's normalizeCorrectAnswer so the frontend always
          // receives a consistent format regardless of how the question was saved.
          const normalized = AdvancedQuizGrader.normalizeCorrectAnswer(question);
          return {
            question_id: question.id,
            question_text: question.questionBank?.question_text,
            question_type: question.questionBank?.question_type,
            question_data: question.questionBank?.question_data,
            points: question.points,
            order: question.order,
            explanation: question.questionBank?.explanation,
            correct_answer: normalized.data,
            student_answer: attemptsByQuestion[question.id]?.submitted_answer,
            is_correct: attemptsByQuestion[question.id]?.is_correct,
            points_earned: attemptsByQuestion[question.id]?.points_earned,
            time_taken: attemptsByQuestion[question.id]?.time_taken,
            // Staff see every test, hidden ones included.
            grading_details: attemptsByQuestion[question.id]?.grading_details ?? null,
          };
        }),
      },
    });
  } catch (error) {
    console.error("Get submission for grading error:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// @desc    Grade a submission
// @route   POST /api/quiz-submissions/:submissionId/grade
// @access  Private/Instructor/Admin
export const gradeSubmission = async (req: Request, res: Response) => {
  const transaction = await sequelize.transaction();
  try {
    const { submissionId } = req.params;
    const { grades, feedback } = req.body; // grades: { question_id: points_earned }

    const submission = await QuizSubmission.findByPk(submissionId, {
      include: [
        {
          model: Quiz,
          as: "quiz",
          include: [
            {
              model: QuizQuestion,
              as: "questions",
              attributes: ["id", "points"],
            },
          ],
        },
        {
          model: QuizAttempt,
          as: "attempts",
        },
      ],
      transaction,
    });

    if (!submission) {
      await transaction.rollback();
      return res
        .status(404)
        .json({ success: false, message: "Submission not found" });
    }

    const quiz = submission.quiz;

    // Manual grading: the quiz's creator or a super admin only
    if (
      !req.user.permissions?.has("QUIZZES_GRADE") ||
      !(await canGradeQuiz(req, quiz))
    ) {
      await transaction.rollback();
      return res.status(403).json({
        success: false,
        message: GRADE_DENIED_MESSAGE,
      });
    }

    // Update individual attempt grades
    let totalEarned = 0;
    for (const attempt of submission.attempts || []) {
      const questionGrade = grades[attempt.question_id];
      if (questionGrade !== undefined) {
        await attempt.update(
          {
            points_earned: questionGrade,
            is_correct: questionGrade > 0,
          },
          { transaction },
        );
        totalEarned += Number(questionGrade);
      } else {
        totalEarned += parseFloat(String(attempt.points_earned)) || 0;
      }
    }

    // Calculate final scores
    const maxPossible =
      quiz?.questions?.reduce((sum, q) => sum + (parseFloat(String(q.points)) || 0), 0) || 0;
    const percentage = maxPossible > 0 ? (totalEarned / maxPossible) * 100 : 0;
    const passed = isPassed(percentage, quiz);

    // Update submission
    await submission.update(
      {
        total_score: totalEarned,
        percentage,
        passed,
        grade_status: "graded",
        graded_at: new Date(),
        graded_by: req.user.id,
        feedback,
      },
      { transaction },
    );

    await transaction.commit();

    res.status(200).json({
      success: true,
      data: {
        submission_id: submission.id,
        final_score: totalEarned,
        max_score: maxPossible,
        percentage,
        passed,
        message: "Submission graded successfully",
      },
    });
  } catch (error) {
    await transaction.rollback();
    console.error("Grade submission error:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// @desc    Get quiz analytics
// @route   GET /api/quizzes/:quizId/analytics
// @access  Private/Instructor/Admin
export const getQuizAnalytics = async (req: Request, res: Response) => {
  try {
    const { quizId } = req.params;

    const quiz = await Quiz.findByPk(quizId);
    if (!quiz) {
      return res
        .status(404)
        .json({ success: false, message: "Quiz not found" });
    }

    // Check authorization - only instructors or admins
    if (
      !req.user.permissions?.has("QUIZZES_GRADE")
    ) {
      return res.status(403).json({
        success: false,
        message: "Not authorized to view quiz analytics",
      });
    }

    // Get all submissions
    const submissions = await QuizSubmission.findAll({
      where: {
        quiz_id: quizId,
        status: "completed",
      },
      include: [
        {
          model: User,
          as: "submissionStudent",
          attributes: ["id", "first_name", "last_name", "email"],
        },
      ],
    });

    // Get all attempts
    const attempts = await QuizAttempt.findAll({
      where: { quiz_id: quizId },
      include: [
        {
          model: QuizQuestion,
          as: "attemptQuestion",
          include: [
            {
              model: QuestionBank,
              as: "questionBank",
              attributes: ["question_text", "question_type"],
            },
          ],
        },
      ],
    });

    // Calculate analytics
    const totalSubmissions = submissions.length;
    const averageScore =
      totalSubmissions > 0
        ? submissions.reduce((sum, s) => sum + s.percentage, 0) /
          totalSubmissions
        : 0;
    const highestScore =
      totalSubmissions > 0
        ? Math.max(...submissions.map((s) => s.percentage))
        : 0;
    const lowestScore =
      totalSubmissions > 0
        ? Math.min(...submissions.map((s) => s.percentage))
        : 0;
    const passCount = submissions.filter((s) => s.passed).length;
    const passRate =
      totalSubmissions > 0 ? (passCount / totalSubmissions) * 100 : 0;

    // Question difficulty analysis
    const questionStats: Record<number, any> = {};
    attempts.forEach((attempt) => {
      const questionId = attempt.question_id;
      if (!questionStats[questionId]) {
        questionStats[questionId] = {
          question_id: questionId,
          question_text:
            (
              attempt as any
            ).attemptQuestion?.questionBank?.question_text?.substring(0, 50) +
            "...",
          total_attempts: 0,
          correct_attempts: 0,
          average_points: 0,
          total_points_earned: 0,
        };
      }
      questionStats[questionId].total_attempts++;
      if (attempt.is_correct) {
        questionStats[questionId].correct_attempts++;
      }
      questionStats[questionId].total_points_earned +=
        attempt.points_earned || 0;
    });

    const questionAnalytics = Object.values(questionStats).map((stat: any) => ({
      ...stat,
      correct_rate:
        stat.total_attempts > 0
          ? (stat.correct_attempts / stat.total_attempts) * 100
          : 0,
      average_points:
        stat.total_attempts > 0
          ? stat.total_points_earned / stat.total_attempts
          : 0,
      difficulty_score:
        stat.total_attempts > 0
          ? (1 - stat.correct_attempts / stat.total_attempts) * 100
          : 0,
    }));

    // Student performance
    const studentStats: Record<number, any> = {};
    submissions.forEach((submission) => {
      const studentId = submission.student_id;
      if (!studentStats[studentId]) {
        studentStats[studentId] = {
          student_id: studentId,
          student_name: (submission as any).submissionStudent?.full_name,
          student_email: (submission as any).submissionStudent?.email,
          attempts: 0,
          total_score: 0,
          best_score: 0,
          total_time: 0,
          last_attempt: null,
        };
      }
      studentStats[studentId].attempts++;
      studentStats[studentId].total_score += submission.percentage;
      studentStats[studentId].best_score = Math.max(
        studentStats[studentId].best_score,
        submission.percentage,
      );
      studentStats[studentId].total_time += submission.time_taken;
      if (
        !studentStats[studentId].last_attempt ||
        (submission.completed_at &&
          submission.completed_at > studentStats[studentId].last_attempt)
      ) {
        studentStats[studentId].last_attempt = submission.completed_at;
      }
    });

    const studentAnalytics = Object.values(studentStats).map((stat: any) => ({
      ...stat,
      average_score: stat.attempts > 0 ? stat.total_score / stat.attempts : 0,
    }));

    res.status(200).json({
      success: true,
      data: {
        quiz_id: quiz.id,
        quiz_title: quiz.title,
        total_submissions: totalSubmissions,
        average_score: Math.round(averageScore * 100) / 100,
        highest_score: Math.round(highestScore * 100) / 100,
        lowest_score: Math.round(lowestScore * 100) / 100,
        pass_rate: Math.round(passRate * 100) / 100,
        question_analytics: questionAnalytics,
        student_analytics: studentAnalytics,
        generated_at: new Date(),
      },
    });
  } catch (error) {
    console.error("Get quiz analytics error:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// @desc    Get all submissions for a quiz
// @route   GET /api/quizzes/:quizId/submissions
// @access  Private/Instructor/Admin
export const getQuizSubmissions = async (req: Request, res: Response) => {
  try {
    const { quizId } = req.params;
    const { status, grade_status, student_id } = req.query;

    const quiz = await Quiz.findByPk(quizId);
    if (!quiz) {
      return res
        .status(404)
        .json({ success: false, message: "Quiz not found" });
    }


    let whereClause: any = { quiz_id: quizId };

    if (status) {
      whereClause.status = status;
    }
    if (grade_status) {
      whereClause.grade_status = grade_status;
    }
    if (student_id) {
      whereClause.student_id = student_id;
    }

    const submissions = await QuizSubmission.findAll({
      where: whereClause,
      include: [
        {
          model: User,
          as: "submissionStudent",
          attributes: [
            "id",
            "first_name",
            "last_name",
            "email",
            "profile_image",
          ],
        },
        {
          model: User,
          as: "submissionGrader",
          attributes: ["id", "first_name", "last_name"],
          required: false,
        },
      ],
      order: [["completed_at", "DESC"]],
    });

    // Deduplicate: keep one submission per student.
    // Priority: completed/graded > completed/auto_graded > completed/pending > in_progress/expired
    // Within the same priority tier, keep the most recent (already DESC-sorted above).
    const statusPriority = (s: any): number => {
      if (s.status === "completed" && s.grade_status === "graded") return 4;
      if (s.status === "completed" && s.grade_status === "auto_graded") return 3;
      if (s.status === "completed") return 2;
      return 1;
    };

    const bestByStudent = new Map<number, (typeof submissions)[0]>();
    for (const sub of submissions) {
      const existing = bestByStudent.get(sub.student_id);
      if (!existing || statusPriority(sub) > statusPriority(existing)) {
        bestByStudent.set(sub.student_id, sub);
      }
    }

    const deduped = Array.from(bestByStudent.values());

    res.status(200).json({
      success: true,
      count: deduped.length,
      data: deduped.map((submission) => ({
        submission_id: submission.id,
        student_id: submission.student_id,
        student_name: (submission as any).submissionStudent?.full_name,
        student_email: (submission as any).submissionStudent?.email,
        attempt_number: submission.attempt_number,
        status: submission.status,
        grade_status: submission.grade_status,
        total_score: submission.total_score,
        max_score: submission.max_score,
        percentage: submission.percentage,
        passed: submission.passed,
        time_taken: submission.time_taken,
        started_at: submission.started_at,
        completed_at: submission.completed_at,
        graded_at: submission.graded_at,
        graded_by: submission.grader?.full_name,
        feedback: submission.feedback,
      })),
    });
  } catch (error) {
    console.error("Get quiz submissions error:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// @desc    Update submission feedback
// @route   PUT /api/quiz-submissions/:submissionId/feedback
// @access  Private/Instructor/Admin
export const updateSubmissionFeedback = async (req: Request, res: Response) => {
  const transaction = await sequelize.transaction();
  try {
    const { submissionId } = req.params;
    const { feedback } = req.body;

    const submission = await QuizSubmission.findByPk(submissionId, {
      include: [
        {
          model: Quiz,
          as: "quiz",
        },
      ],
      transaction,
    });

    if (!submission) {
      await transaction.rollback();
      return res
        .status(404)
        .json({ success: false, message: "Submission not found" });
    }

    const quiz = submission.quiz;

    // Feedback is part of grading: the quiz's creator or a super admin only
    if (
      !req.user.permissions?.has("QUIZZES_GRADE") ||
      !(await canGradeQuiz(req, quiz))
    ) {
      await transaction.rollback();
      return res.status(403).json({
        success: false,
        message: "Only a teacher of this subject, the creator or a super admin can update feedback",
      });
    }

    await submission.update({ feedback }, { transaction });
    await transaction.commit();

    res.status(200).json({
      success: true,
      data: {
        submission_id: submission.id,
        feedback: submission.feedback,
      },
    });
  } catch (error) {
    await transaction.rollback();
    console.error("Update submission feedback error:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// @desc    Initialize a manual submission (no online attempt) for grading paper-based work
// @route   POST /api/quizzes/:quizId/submissions/initialize-manual
// @access  Private/Instructor/Admin
export const initializeManualSubmission = async (req: Request, res: Response) => {
  const transaction = await sequelize.transaction();
  try {
    const { quizId } = req.params;
    const { student_id } = req.body;

    if (!student_id) {
      await transaction.rollback();
      return res.status(400).json({ success: false, message: "student_id is required" });
    }

    const quiz = await Quiz.findByPk(quizId, {
      include: [
        {
          model: QuizQuestion,
          as: "questions",
          attributes: ["id", "points"],
        },
      ],
      transaction,
    });

    if (!quiz) {
      await transaction.rollback();
      return res.status(404).json({ success: false, message: "Quiz not found" });
    }

    if (!(await canGradeQuiz(req, quiz))) {
      await transaction.rollback();
      return res.status(403).json({
        success: false,
        message: "Not authorized to create submissions for this quiz",
      });
    }

    const student = await User.findByPk(student_id, { transaction });
    if (!student) {
      await transaction.rollback();
      return res.status(404).json({ success: false, message: "Student not found" });
    }

    const questions = quiz.questions || [];
    const maxScore = questions.reduce((sum, q) => sum + (parseFloat(String(q.points)) || 0), 0);

    // Abandon any stale in_progress submissions so they don't show as duplicates
    await QuizSubmission.update(
      { status: "abandoned" },
      {
        where: { quiz_id: quizId, student_id, status: "in_progress" },
        transaction,
      },
    );

    const existingCount = await QuizSubmission.count({
      where: { quiz_id: quizId, student_id },
      transaction,
    });

    const now = new Date();

    const submission = await QuizSubmission.create(
      {
        quiz_id: Number(quizId),
        student_id,
        status: "completed",
        grade_status: "pending",
        total_score: 0,
        max_score: maxScore,
        percentage: 0,
        passed: false,
        attempt_number: existingCount + 1,
        started_at: now,
        completed_at: now,
        time_taken: 0,
      },
      { transaction },
    );

    for (const question of questions) {
      await QuizAttempt.create(
        {
          quiz_id: Number(quizId),
          question_id: question.id,
          student_id,
          submission_id: submission.id,
          status: "completed",
          started_at: now,
          completed_at: now,
          time_taken: 0,
          points_earned: 0,
        },
        { transaction },
      );
    }

    await transaction.commit();

    res.status(201).json({
      success: true,
      data: {
        submission_id: submission.id,
        quiz_id: Number(quizId),
        student_id,
        max_score: maxScore,
        questions_count: questions.length,
        message: "Manual submission initialized. You can now assign marks.",
      },
    });
  } catch (error) {
    await transaction.rollback();
    console.error("Initialize manual submission error:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// @desc    List the students enrolled in a quiz's subject (for the manual
//          marks wizard). Roster comes from the MIS enrolled-students endpoint
//          for the quiz's course + the requester's current term; each MIS
//          student is mapped to a local User row (created on demand) so the
//          returned `id` is the local PK that initializeManualSubmission /
//          QuizSubmission.student_id expect.
// @route   GET /api/quizzes/:quizId/students?search=...
// @access  Private/Instructor/Admin
export const getQuizStudents = async (req: Request, res: Response) => {
  try {
    const { quizId } = req.params;
    const search = String(req.query.search ?? "").trim().toLowerCase();

    const quiz = await Quiz.findByPk(quizId, { attributes: ["id", "course_id"] });
    if (!quiz) {
      return res.status(404).json({ success: false, message: "Quiz not found" });
    }

    const applySearch = <T extends { first_name?: string; last_name?: string; email?: string }>(
      rows: T[],
    ) =>
      !search
        ? rows
        : rows.filter((r) =>
            `${r.first_name ?? ""} ${r.last_name ?? ""} ${r.email ?? ""}`
              .toLowerCase()
              .includes(search),
          );

    const toPayload = (
      rows: { id: number; first_name?: string; last_name?: string; email?: string }[],
    ) => ({
      success: true,
      count: rows.length,
      data: rows
        .map((r) => ({
          id: r.id,
          name: `${r.first_name ?? ""} ${r.last_name ?? ""}`.trim() || r.email || `User #${r.id}`,
          email: r.email ?? "",
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    });

    // --- Preferred path: MIS enrolled students for this subject + term ---
    const token = getMisToken(req);
    if (token && quiz.course_id) {
      try {
        const termId = await resolveAcademicTermId(req);
        const misResponse = await axios.get(
          `${process.env.NGA_MIS_BASE_URL}/academics/subjects/${quiz.course_id}/terms/${termId}/students`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json",
            },
          },
        );

        // Active students only (ACTIVE_USERS_CONTRACTS.md): an inactive
        // student (MIS status on the row, or the local users.mis_status) is
        // neither listed nor given a local account by the findOrCreate below.
        const enrolled: any[] = await filterActiveMisRows(
          misResponse.data?.success ? misResponse.data.data || [] : [],
        );

        const noCard = (await noCardIds(req)).mis;
        const normalized = enrolled
          .map((s: any) => ({
            mis_user_id: Number(s.user_id ?? s.id),
            first_name: s.first_name ?? "",
            last_name: s.last_name ?? "",
            email: s.email ?? s.username ?? "",
          }))
          .filter((s) => !isNaN(s.mis_user_id) && s.mis_user_id > 0)
          // A student who gets no report card this term is not expected to have a mark.
          .filter((s) => !noCard.has(s.mis_user_id));

        const filtered = applySearch(normalized);

        // Map each MIS student to a local User row (create on demand) so the
        // returned id is usable by the manual-submission endpoints.
        const resolved = await Promise.all(
          filtered.map(async (s) => {
            const [localUser] = await User.findOrCreate({
              where: { mis_user_id: s.mis_user_id },
              defaults: {
                // A student without a last name must not break the whole roster.
                ...namesFromMis({ first_name: s.first_name, last_name: s.last_name }, s.email),
                email:
                  s.email || `mis-${s.mis_user_id}@placeholder.local`,
                password: "MIS_AUTH",
                role: "student",
                mis_user_id: s.mis_user_id,
              } as any,
            });
            return {
              id: localUser.id,
              first_name: localUser.first_name || s.first_name,
              last_name: localUser.last_name || s.last_name,
              email: localUser.email || s.email,
            };
          }),
        );

        return res.status(200).json(toPayload(resolved));
      } catch (misError: any) {
        console.warn(
          "getQuizStudents: MIS roster fetch failed, falling back to local users:",
          misError.message,
        );
      }
    }

    // --- Fallback: local student accounts only (pre-MIS behaviour) ---
    const where: any = { role: "student", [Op.and]: [activeUserWhere()] };
    if (search) {
      const term = `%${search}%`;
      where[Op.or] = [
        { first_name: { [Op.like]: term } },
        { last_name: { [Op.like]: term } },
        { email: { [Op.like]: term } },
      ];
    }

    const users = await User.findAll({
      where,
      attributes: ["id", "first_name", "last_name", "email"],
      order: [["first_name", "ASC"], ["last_name", "ASC"]],
      limit: 100,
    });

    return res.status(200).json(
      toPayload(
        users.map((u) => ({
          id: u.id,
          first_name: u.first_name,
          last_name: u.last_name,
          email: u.email,
        })),
      ),
    );
  } catch (error) {
    console.error("Get quiz students error:", error);
    res.status(500).json({ success: false, message: "Server error" });
  }
};
