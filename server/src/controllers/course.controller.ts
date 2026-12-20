import { studentsOffFor } from "../services/reportCardStudentsOff";
import { COUNTED_MARKS } from "../models/Assignment.model";
import { loadWeightingForRequest, subjectIsMapped, weightedSubjectMark } from "../services/marksWeighting";
import { Request, Response } from "express";
import axios from "axios";
import {
  getMisToken,
  hasMisToken,
  resolveAcademicTermId,
  resolveAcademicYearId,
  handleMisError,
  fetchEnrolledStudents,
  fetchEnrolledStudentsRaw, resolveSelectedAcademicPeriodNames } from "../utils/misUtils";
import { isActiveStatus, misRowStatus } from "../utils/activeUsers";
import {
  Assignment,
  Submission,
  Quiz,
  QuizSubmission,
  QuizQuestion,
  User,
} from "../models";
import { Op } from "sequelize";
import { bestBySubmissionScore, submissionBelongsTo } from "../utils/gradeMatching";
import { assignmentStatusScope, quizStatusScope, termScope } from "../utils/courseItemScope";
import {
  buildManualAssessmentRow,
  fetchManualAssessments,
} from "../utils/manualAssessments";

// @desc    Get all courses
// @route   GET /api/courses
// @access  Private
export const getCourses = async (req: Request, res: Response) => {
  try {
    const token = getMisToken(req);

    if (!token) {
      return res
        .status(401)
        .json({ success: false, message: "Authentication required" });
    }

    // Build query parameters
    let endpoint = "/academics/subjects"; // Default for admin
    let params: any = {};

    if (req.user?.role === "instructor") {
      endpoint = "/academics/my-assigned-subjects";
      // MIS's getMyAssignedSubjects reads `academic_term_id`, not `termId` --
      // sending the wrong key meant this filter was silently ignored and
      // every assignment the teacher ever had (across all years) came back.
      // MIS internally resolves the term to its academic year and filters on
      // that, so this one param is enough to scope by the selected year too.
      const termId = await resolveAcademicTermId(req);
      if (termId) params.academic_term_id = termId;
    } else if (req.user?.role === "student" && req.user.mis_user_id) {
      endpoint = `/academics/students/${req.user.mis_user_id}/enrolled-subjects`;
      // Without academic_year_id, MIS returns every enrollment the student
      // has ever had, across every year -- scope to the selected year.
      const yearId = await resolveAcademicYearId(req);
      if (yearId) params.academic_year_id = yearId;
    } else if (req.user?.role === "admin") {
      endpoint = "/academics/subjects";
      // Note: /academics/subjects (admin catalog) is not term-scoped on the
      // MIS side; this param is a no-op there today but kept for forward
      // compatibility and left unset when no term can be resolved.
      const termId = await resolveAcademicTermId(req);
      if (termId) params.academic_term_id = termId;
    }

    // Call NGA MIS API
    console.log(
      `📡 Course API: Fetching from ${process.env.NGA_MIS_BASE_URL}${endpoint}`,
    );
    console.log(
      `🔑 Course API Token (first 20): ${token?.substring(0, 20)}...`,
    );

    const response = await axios.get(
      `${process.env.NGA_MIS_BASE_URL}${endpoint}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        params,
      },
    );

    console.log(`✅ Course API Response Status: ${response.status}`);
    console.log(`📦 Course API Success Field: ${response.data?.success}`);

    if (response.data.success) {
      // Map subjects to courses format
      const subjects = response.data.data || [];
      const courses = subjects.map((subject: any) => ({
        id: subject.id || subject.subject_id,
        title: subject.name || subject.subject_name || subject.title,
        code: subject.code || subject.subject_code,
        description: subject.description,
        credits: 3, // Default credits
        start_date: null,
        end_date: null,
        is_active: true,
        max_students: 50,
        instructor_id: req.user?.role === "instructor" ? req.user.id : null,
        created_at: subject.created_at || new Date().toISOString(),
        updated_at: subject.updated_at || new Date().toISOString(),
        class_group_id:
          subject.class_group_id || subject.grades?.[0]?.class_group_id || null,
        academic_term_id:
          subject.academic_term_id ||
          subject.grades?.[0]?.academic_term_id ||
          null,
        instructor:
          req.user?.role === "instructor"
            ? {
                first_name: req.user.first_name,
                last_name: req.user.last_name,
              }
            : null,
      }));

      res
        .status(200)
        .json({ success: true, count: courses.length, data: courses });
    } else {
      res.status(500).json({
        success: false,
        message: "Failed to fetch subjects from NGA MIS",
      });
    }
  } catch (error: any) {
    return handleMisError(error, res, "Error fetching courses");
  }
};

// @desc    Get class groups from MIS
// @route   GET /api/courses/class-groups
// @access  Private
export const getClassGroups = async (req: Request, res: Response) => {
  try {
    const token = getMisToken(req);
    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }

    const response = await axios.get(
      `${process.env.NGA_MIS_BASE_URL}/academics/class-groups`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
      },
    );

    res.status(200).json(response.data);
  } catch (error: any) {
    return handleMisError(error, res, "Error fetching class groups");
  }
};

// @desc    Get single course
// @route   GET /api/courses/:id
// @access  Public
export const getCourse = async (req: Request, res: Response) => {
  try {
    const token = getMisToken(req);

    if (!token) {
      return res
        .status(401)
        .json({ success: false, message: "Authentication required" });
    }

    const courseId = parseInt(req.params.id);

    if (isNaN(courseId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid course ID. Please provide a numeric ID.",
      });
    }

    // Get enrolled students for this subject and term (dynamic) from MIS.
    // Honors ?academicTermId= so admins can view a past term's roster
    // instead of always the requester's current term.
    const termId = await resolveAcademicTermId(req);
    const enrolledStudents = await fetchEnrolledStudents(token, req.params.id, termId);

    // Get subject details from MIS
    let subjectDetails: any = {};
    try {
      const subjectResponse = await axios.get(
        `${process.env.NGA_MIS_BASE_URL}/academics/subjects/${courseId}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
        },
      );
      if (subjectResponse.data.success) {
        const sData = subjectResponse.data.data;
        subjectDetails = Array.isArray(sData) ? sData[0] : sData || {};
      }

      // If class_group_id is still missing and user is an instructor, try my-assigned-subjects fallback
      if (
        !subjectDetails.class_group_id &&
        !subjectDetails.grades?.[0]?.class_group_id &&
        req.user?.role === "instructor"
      ) {
        console.log(
          `🔍 [Course] Attempting fallback for instructor assignments for course ${courseId}...`,
        );
        const assignedResponse = await axios.get(
          `${process.env.NGA_MIS_BASE_URL}/academics/my-assigned-subjects`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json",
            },
          },
        );

        if (assignedResponse.data.success) {
          const assignedSubjects = assignedResponse.data.data || [];
          const matchedSubject = assignedSubjects.find(
            (s: any) => (s.id || s.subject_id) === courseId,
          );
          if (matchedSubject && matchedSubject.grades?.[0]) {
            subjectDetails = {
              ...subjectDetails,
              class_group_id: matchedSubject.grades[0].class_group_id,
              academic_term_id: matchedSubject.grades[0].academic_term_id,
            };
            console.log(
              `✅ [Course] Resolved class_group_id: ${subjectDetails.class_group_id} from assignments`,
            );
          }
        }
      }
    } catch (subjectError: any) {
      console.warn(
        `Could not fetch subject details for course ${courseId}:`,
        subjectError.response?.data || subjectError.message,
      );
    }

    // Get local statistics (assignments, quizzes)
    const statistics = await getCourseLocalStatistics(courseId, req, termId);

    // Map enrolled students to match UserFullData structure expected by frontend
    const mappedStudents = enrolledStudents.map((s: any) => ({
      user: {
        id: s.id || s.user_id,
        user_id: s.user_id || s.id,
        first_name: s.first_name,
        last_name: s.last_name,
        email: s.email,
        profile_image: s.profile_image,
        role: "student",
      },
      profile: {
        first_name: s.first_name,
        last_name: s.last_name,
      },
      roles: [],
      permissions: [],
    }));

    // Return statistics and enrollment to complement Redux list data
    res.status(200).json({
      success: true,
      data: {
        id: courseId,
        title:
          subjectDetails.name ||
          subjectDetails.subject_name ||
          subjectDetails.title ||
          "Course Details",
        code: subjectDetails.code || subjectDetails.subject_code || "",
        description: subjectDetails.description || "",
        credits: subjectDetails.credits || 0,
        class_group_id:
          subjectDetails.class_group_id ||
          subjectDetails.grades?.[0]?.class_group_id ||
          null,
        academic_term_id:
          subjectDetails.academic_term_id ||
          subjectDetails.grades?.[0]?.academic_term_id ||
          null,
        statistics,
        enrolledStudents: mappedStudents,
      },
    });
  } catch (error: any) {
    if (error.response?.status === 404) {
      return res
        .status(404)
        .json({ success: false, message: "Course not found" });
    } else if (error.response?.status === 403) {
      // For 403 errors, still return course data but with local statistics
      console.warn(
        `MIS API returned 403 for course ${req.params.id}, returning local course data and statistics`,
      );

      const id = parseInt(req.params.id);
      if (isNaN(id)) {
        return res
          .status(400)
          .json({ success: false, message: "Invalid course ID" });
      }
      const statistics = await getCourseLocalStatistics(id, req, await resolveAcademicTermId(req));

      // Return course data with local statistics since MIS access failed
      const course = {
        id: req.params.id,
        title: `Course ${req.params.id}`,
        code: `COURSE${req.params.id}`,
        description: "Course details restricted in MIS - using local data",
        credits: 3,
        start_date: null,
        end_date: null,
        is_active: true,
        max_students: 50,
        instructor_id: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        courseInstructor: null,
        enrolledStudents: [],
        statistics,
      };

      return res.status(200).json({ success: true, data: course });
    }
    return handleMisError(error, res, "Error fetching course");
  }
};

/**
 * Local statistics for a course page. The counts feed the tab badges, so they
 * follow the same scope as the lists behind the tabs (utils/courseItemScope):
 * the selected term, and only what this caller may see. Removed assignments
 * are reported in by_status but not in the total.
 */
async function getCourseLocalStatistics(courseId: number, req: Request, termId: number | null) {
  // Get assignments statistics for this course
  let assignmentsStats = {
    total: 0,
    by_status: { draft: 0, published: 0, completed: 0, removed: 0 } as any,
    total_submissions: 0,
    average_submissions_per_assignment: 0,
  };

  try {
    // Get all assignments for this course
    const assignments = await Assignment.findAll({
      where: { course_id: courseId, ...termScope(termId), ...assignmentStatusScope(req) },
      include: [
        {
          model: Submission,
          required: false,
        },
      ],
    });

    const live = assignments.filter((a) => a.status !== "removed");
    assignmentsStats.total = live.length;

    // Count assignments by status
    assignments.forEach((assignment) => {
      assignmentsStats.by_status[assignment.status] =
        (assignmentsStats.by_status[assignment.status] || 0) + 1;
    });

    // Calculate total submissions
    assignmentsStats.total_submissions = live.reduce(
      (total, assignment) => total + (assignment.submissions?.length || 0),
      0,
    );

    // Calculate average submissions per assignment
    assignmentsStats.average_submissions_per_assignment =
      assignmentsStats.total > 0
        ? Math.round(
            (assignmentsStats.total_submissions / assignmentsStats.total) * 100,
          ) / 100
        : 0;
  } catch (assignmentError: any) {
    console.warn(
      "Could not fetch assignments statistics:",
      assignmentError.message,
    );
  }

  // Get quizzes statistics for this course
  let quizzesStats = {
    total: 0,
    by_status: { draft: 0, published: 0, completed: 0 } as any,
    by_type: { practice: 0, graded: 0, exam: 0 } as any,
    total_submissions: 0,
    average_score: 0,
    pass_rate: 0,
  };

  try {
    // Get all quizzes for this course
    const quizzes = await Quiz.findAll({
      where: { course_id: courseId, ...termScope(termId), ...quizStatusScope(req) },
    });

    quizzesStats.total = quizzes.length;

    // Count quizzes by status and type
    quizzes.forEach((quiz) => {
      quizzesStats.by_status[quiz.status] =
        (quizzesStats.by_status[quiz.status] || 0) + 1;
      quizzesStats.by_type[quiz.type] =
        (quizzesStats.by_type[quiz.type] || 0) + 1;
    });

    // Get all quiz submissions for this course's quizzes
    const quizIds = quizzes.map((quiz) => quiz.id);
    if (quizIds.length > 0) {
      const quizSubmissions = await QuizSubmission.findAll({
        where: { quiz_id: { [Op.in]: quizIds } },
      });

      // Calculate submission statistics
      let totalScore = 0;
      let totalSubmissions = 0;
      let passedCount = 0;

      quizSubmissions.forEach((submission: any) => {
        totalSubmissions++;
        totalScore += submission.percentage;
        if (submission.passed) {
          passedCount++;
        }
      });

      quizzesStats.total_submissions = totalSubmissions;
      quizzesStats.average_score =
        totalSubmissions > 0
          ? Math.round((totalScore / totalSubmissions) * 100) / 100
          : 0;
      quizzesStats.pass_rate =
        totalSubmissions > 0
          ? Math.round((passedCount / totalSubmissions) * 100)
          : 0;
    }
  } catch (quizError: any) {
    console.warn("Could not fetch quizzes statistics:", quizError.message);
  }

  return {
    assignments: assignmentsStats,
    quizzes: quizzesStats,
  };
}

// @desc    Create course
// @route   POST /api/courses
// @access  Private/Instructor/Admin
export const createCourse = async (req: Request, res: Response) => {
  try {
    const token = getMisToken(req);

    if (!token) {
      return res
        .status(401)
        .json({ success: false, message: "Authentication required" });
    }

    const {
      title,
      description,
      code,
      credits,
      start_date,
      end_date,
      max_students = 50,
    } = req.body;

    // Call NGA MIS API to create subject
    const response = await axios.post(
      `${process.env.NGA_MIS_BASE_URL}/academics/subjects`,
      {
        name: title,
        code,
        description,
      },
      {
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
      },
    );

    if (response.data.success) {
      const subject = response.data.data;
      // Map back to course format
      const course = {
        id: subject.id,
        title: subject.name,
        code: subject.code,
        description: subject.description,
        credits: credits || 3,
        start_date,
        end_date,
        is_active: true,
        max_students,
        instructor_id: req.user?.id || null,
        created_at: subject.created_at || new Date().toISOString(),
        updated_at: subject.updated_at || new Date().toISOString(),
      };

      res.status(201).json({ success: true, data: course });
    } else {
      res.status(400).json({
        success: false,
        message: response.data.message || "Failed to create course",
      });
    }
  } catch (error: any) {
    return handleMisError(error, res, "Error creating course");
  }
};

// @desc    Update course
// @route   PUT /api/courses/:id
// @access  Private/Instructor/Admin
export const updateCourse = async (req: Request, res: Response) => {
  try {
    const token = getMisToken(req);

    if (!token) {
      return res.status(400).json({
        success: false,
        message: "MIS authentication required. Please log in again.",
      });
    }

    const { title, description, code, credits, start_date, end_date } =
      req.body;

    // Call NGA MIS API to update subject
    const response = await axios.put(
      `${process.env.NGA_MIS_BASE_URL}/academics/subjects/${req.params.id}`,
      {
        name: title,
        code,
        description,
      },
      {
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
      },
    );

    if (response.data.success) {
      const subject = response.data.data;
      // Map back to course format
      const course = {
        id: subject.id,
        title: subject.name,
        code: subject.code,
        description: subject.description,
        credits: credits || 3,
        start_date,
        end_date,
        is_active: true,
        max_students: 50,
        instructor_id: null,
        created_at: subject.created_at || new Date().toISOString(),
        updated_at: subject.updated_at || new Date().toISOString(),
      };

      res.status(200).json({ success: true, data: course });
    } else {
      res.status(404).json({ success: false, message: "Course not found" });
    }
  } catch (error: any) {
    if (error.response?.status === 404) {
      return res
        .status(404)
        .json({ success: false, message: "Course not found" });
    }
    return handleMisError(error, res, "Error updating course");
  }
};

// @desc    Get enrolled students for a course
// @route   GET /api/courses/:id/students
// @access  Private
export const getCourseStudents = async (req: Request, res: Response) => {
  try {
    const token = getMisToken(req);

    if (!token) {
      return res
        .status(401)
        .json({ success: false, message: "Authentication required" });
    }

    // Get enrolled students for this subject and term (dynamic)
    const termId = await resolveAcademicTermId(req);
    const enrolled = await fetchEnrolledStudents(token, req.params.id, termId);
    // This list feeds the marks and report card screens: a student who gets no
    // report card this term (Report card settings) is not on them.
    const names = await resolveSelectedAcademicPeriodNames(req).catch(() => ({ term: null, academicYear: null }) as { term: string | null; academicYear: string | null });
    const noCard = await studentsOffFor(names.term, names.academicYear);
    const enrolledStudents = enrolled.filter((s: any) => !noCard.has(Number(s.user_id ?? s.id)));

    // Map enrolled students to match UserFullData structure expected by frontend
    const mappedStudents = enrolledStudents.map((s: any) => ({
      user: {
        id: s.id || s.user_id,
        user_id: s.user_id || s.id,
        first_name: s.first_name,
        last_name: s.last_name,
        email: s.email,
        profile_image: s.profile_image,
        role: "student",
      },
      profile: {
        first_name: s.first_name,
        last_name: s.last_name,
      },
      roles: [],
      permissions: [],
    }));

    res.status(200).json({ success: true, data: mappedStudents });
  } catch (error: any) {
    return handleMisError(error, res, "Error fetching course students");
  }
};

// @desc    Delete course
// @route   DELETE /api/courses/:id
// @access  Private/Instructor/Admin
export const deleteCourse = async (req: Request, res: Response) => {
  try {
    const token = getMisToken(req);

    if (!token) {
      return res.status(400).json({
        success: false,
        message: "MIS authentication required. Please log in again.",
      });
    }

    // Call NGA MIS API to delete subject
    const response = await axios.delete(
      `${process.env.NGA_MIS_BASE_URL}/academics/subjects/${req.params.id}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
      },
    );

    if (response.data.success) {
      res.status(200).json({ success: true, data: {} });
    } else {
      res.status(404).json({ success: false, message: "Course not found" });
    }
  } catch (error: any) {
    console.error(
      "Delete course error:",
      error.response?.data || error.message,
    );
    if (error.response?.status === 404) {
      res.status(404).json({ success: false, message: "Course not found" });
    } else {
      res.status(500).json({ success: false, message: "Server error" });
    }
  }
};
// @desc    Get course grades (assignments and quizzes) for all students
// @route   GET /api/courses/:id/grades
// @access  Private/Instructor/Admin
export const getCourseGrades = async (req: Request, res: Response) => {
  try {
    const token = getMisToken(req);

    if (!token) {
      return res
        .status(401)
        .json({ success: false, message: "Authentication required" });
    }

    const courseId = req.params.id;

    // Honors ?academicTermId= so admins can view a past term's roster/marks
    // instead of always the requester's current term.
    const termId = await resolveAcademicTermId(req);
    const termWhere = termId
      ? { [Op.or]: [{ academic_term_id: termId }, { academic_term_id: null }] }
      : undefined;

    // A student looking at their own report is NOT allowed to read the MIS
    // roster (`/academics/subjects/:id/terms/:id/students` is admin-only and
    // the `/academics/my-students` fallback is a teacher endpoint), so both
    // calls 403 and the roster comes back empty. The page then had nothing to
    // build a row from unless the student happened to have a submission —
    // anyone whose subject is assessed only by hand-recorded marks saw "no
    // grade data" while their marks sat in the database. Self-viewers get
    // their own row built locally instead of going through the roster.
    const isSelfView = !req.user?.permissions?.has("COURSES_VIEW_GRADES");

    // 1. Get enrolled students from MIS. The grade sheet is history: the raw
    // roster keeps inactive students (when MIS still lists them) so their
    // marks stay visible; inactive students without marks are dropped below.
    const enrolledStudents = isSelfView
      ? []
      : await fetchEnrolledStudentsRaw(token, courseId, termId);

    // 2. Get all Assignments
    const assignments = await Assignment.findAll({
      where: {
        course_id: courseId,
        status: { [Op.in]: ["published", "completed"] }, // Only show published or completed
        ...termWhere,
      },
      attributes: ["id", "title", "max_score", "due_date", "marks_scope", "part_of_title"],
      order: [["due_date", "ASC"]],
    });

    // 3. Get all Quizzes
    const quizzes = await Quiz.findAll({
      where: {
        course_id: courseId,
        // Published and closed ("completed") quizzes both carry marks.
        status: { [Op.in]: ["published", "completed"] },
        ...termWhere,
      },
      attributes: [
        "id",
        "title",
        "type",
        "passing_score",
        "start_date",
        "created_at",
      ],
      include: [
        {
          model: QuizQuestion,
          attributes: ["points"],
        },
      ],
      order: [["created_at", "ASC"]],
    });

    // Calculate max score for each quiz
    const quizzesWithMaxScore = quizzes.map((quiz) => {
      const maxScore =
        quiz.questions?.reduce((sum, q) => sum + Number(q.points || 0), 0) || 0;
      return {
        id: quiz.id,
        title: quiz.title,
        type: quiz.type,
        max_score: maxScore,
        // The subject report plots assessments on a timeline; a quiz with no
        // window falls back to when it was created.
        date: quiz.start_date ?? quiz.createdAt ?? null,
      };
    });

    // 4. Get all Assignment Submissions
    const assignmentIds = assignments.map((a) => a.id);
    const assignmentSubmissions = await Submission.findAll({
      where: {
        assignment_id: { [Op.in]: assignmentIds },
        // A self view needs one student's rows, not the whole class's.
        ...(isSelfView && req.user ? { student_id: req.user.id } : {}),
      },
      attributes: ["student_id", "assignment_id", "grade", "status"],
      include: [
        {
          model: User,
          as: "student",
          attributes: ["id", "mis_user_id"],
        },
      ],
    });

    // 5. Get all Quiz Submissions
    const quizIds = quizzes.map((q) => q.id);
    const quizSubmissions = await QuizSubmission.findAll({
      where: {
        quiz_id: { [Op.in]: quizIds },
        // Finished attempts (a timed-out attempt is finished too).
        status: { [Op.in]: ["completed", "timed_out"] },
        ...(isSelfView && req.user ? { student_id: req.user.id } : {}),
      },
      attributes: [
        "student_id",
        "quiz_id",
        "total_score",
        "percentage",
        "passed",
      ],
      include: [
        {
          model: User,
          as: "student",
          attributes: ["id", "mis_user_id"],
        },
      ],
      order: [["total_score", "DESC"]],
    });

    // 6. Build the roster.
    let finalStudents: any[] = [];

    if (isSelfView) {
      // One row: the caller. Their name/email come from the local user record,
      // and the id is their MIS id where they have one so the marks a teacher
      // recorded against the MIS roster line up with it.
      const me = req.user
        ? await User.findByPk(req.user.id, {
            attributes: [
              "id",
              "first_name",
              "last_name",
              "email",
              "profile_image",
              "mis_user_id",
            ],
          })
        : null;

      const misId = me?.mis_user_id ?? req.user?.mis_user_id ?? null;
      finalStudents = [
        {
          id: misId ?? `local_${req.user?.id}`,
          user_id: req.user?.id,
          first_name: me?.first_name ?? "",
          last_name: me?.last_name ?? "",
          email: me?.email ?? req.user?.email ?? "",
          profile_image: me?.profile_image ?? null,
          mis_user_id: misId,
        },
      ];
    } else {
      // 6b. Enrich Student List with Local Submitters and Remove Duplicates
      // Extract unique local student IDs from submissions
      const localStudentIds = new Set<number>();
      assignmentSubmissions.forEach((s) => localStudentIds.add(s.student_id));
      quizSubmissions.forEach((s) => localStudentIds.add(s.student_id));

      // Always start with MIS enrolled students as the base
      if (enrolledStudents.length > 0) {
        finalStudents = enrolledStudents.map((student: any) => ({
          id: student.id || student.user_id,
          first_name: student.first_name || student.name?.split(" ")[0] || "",
          last_name:
            student.last_name ||
            student.name?.split(" ").slice(1).join(" ") ||
            "",
          email: student.email || "",
          profile_image: student.profile_image || null,
          mis_user_id: student.id || student.user_id,
          inactive: !isActiveStatus(misRowStatus(student)),
        }));
      }

      // If there are local students who submitted but are NOT in the MIS enrolled list, add them
      if (localStudentIds.size > 0) {
        // Fetch user details for these local students
        const localStudents = await User.findAll({
          where: {
            id: { [Op.in]: Array.from(localStudentIds) },
          },
          attributes: [
            "id",
            "first_name",
            "last_name",
            "email",
            "profile_image",
            "mis_user_id",
            "mis_status",
          ],
        });

        // Add local students who are not already in the final list
        const existingIds = new Set(
          finalStudents.map((s) => s.mis_user_id || s.id),
        );
        localStudents.forEach((localUser) => {
          const localId = localUser.mis_user_id || `local_${localUser.id}`;
          if (!existingIds.has(localId) && !existingIds.has(localUser.id)) {
            finalStudents.push({
              id: localUser.mis_user_id || `local_${localUser.id}`,
              user_id: localUser.id,
              first_name: localUser.first_name,
              last_name: localUser.last_name,
              email: localUser.email,
              profile_image: localUser.profile_image,
              is_local_only: !localUser.mis_user_id,
              mis_user_id: localUser.mis_user_id,
              inactive: !isActiveStatus(localUser.mis_status),
            });
          }
        });
      }

      // If still no students (no MIS enrollment and no local submissions), try to get all local users
      if (finalStudents.length === 0 && localStudentIds.size > 0) {
        const localStudents = await User.findAll({
          where: {
            id: { [Op.in]: Array.from(localStudentIds) },
          },
          attributes: [
            "id",
            "first_name",
            "last_name",
            "email",
            "profile_image",
            "mis_user_id",
          ],
        });
        finalStudents = localStudents.map((localUser) => ({
          id: localUser.mis_user_id || `local_${localUser.id}`,
          user_id: localUser.id,
          first_name: localUser.first_name,
          last_name: localUser.last_name,
          email: localUser.email,
          profile_image: localUser.profile_image,
          is_local_only: !localUser.mis_user_id,
        }));
      }

      // Remove any duplicates from final list
      const studentMap = new Map();
      finalStudents.forEach((student) => {
        const key = student.mis_user_id || student.id || student.email;
        if (!studentMap.has(key)) {
          studentMap.set(key, student);
        }
      });
      finalStudents = Array.from(studentMap.values());

      // Active users only (ACTIVE_USERS_CONTRACTS.md), history kept: tag
      // roster rows whose local account MIS has since made inactive.
      const rosterMisIds = finalStudents
        .filter((st) => !st.inactive && st.mis_user_id)
        .map((st) => Number(st.mis_user_id))
        .filter((n) => Number.isInteger(n) && n > 0);
      if (rosterMisIds.length) {
        try {
          const locals = (await User.findAll({
            where: { mis_user_id: { [Op.in]: rosterMisIds } },
            attributes: ["mis_user_id", "mis_status"],
            raw: true,
          })) as any[];
          const off = new Set(
            (locals ?? []).filter((u) => !isActiveStatus(u?.mis_status)).map((u) => Number(u.mis_user_id)),
          );
          for (const st of finalStudents) if (off.has(Number(st.mis_user_id))) st.inactive = true;
        } catch (e: any) {
          console.warn("getCourseGrades: local status lookup failed:", e?.message);
        }
      }
    }

    // 6b. Teacher-recorded (manual) assessments for this subject/term, plus
    // every roster member's score, so the grade sheet shows offline marks
    // alongside the online ones.
    const { assessments: manualAssessments, scoresByAssessment } =
      await fetchManualAssessments(
        req,
        [courseId],
        finalStudents.flatMap((s) => [s.id, s.user_id, s.mis_user_id]),
      );

    // The report card's own way of weighing marks (mapped categories, kinds of
    // work inside them, the builder's weights) for the overall mark, when the
    // subject maps its work this term; else the plain points total as before.
    const weighting = await loadWeightingForRequest(req, [Number(courseId)]);

    // 7. Aggregate Data
    const studentsWithGrades = finalStudents.map((student) => {
      // A student is known by their MIS id on the roster and by the local
      // users.id on their submissions; either may be missing, so match on
      // whichever ids this row actually has (see utils/gradeMatching).
      const ownsSubmission = (sub: any) => submissionBelongsTo(sub, student);
      const studentAssessments = manualAssessments.map((a) =>
        buildManualAssessmentRow(a, scoresByAssessment, [
          student.id,
          student.user_id,
          student.mis_user_id,
        ]),
      );

      // Assignments Map
      const studentAssignments = assignments.map((assignment) => {
        const sub = assignmentSubmissions.find(
          (s: any) => s.assignment_id === assignment.id && ownsSubmission(s),
        );
        return {
          assignment_id: assignment.id,
          title: assignment.title,
          max_score: assignment.max_score,
          submitted: !!sub,
          grade: sub?.grade !== null ? sub?.grade : null,
          status: sub?.status || "pending",
          // Part of another assessment: shown, but left out of the totals.
          counts_to_final: assignment.marks_scope !== "part_of",
          part_of_title: assignment.part_of_title ?? null,
        };
      });

      // Quizzes Map
      const studentQuizzes = quizzesWithMaxScore.map((quiz) => {
        // Find best submission for this quiz (if multiple allowed)
        // Since we fetched all, we filter by student and quiz
        const subs = quizSubmissions.filter(
          (s: any) => s.quiz_id === quiz.id && ownsSubmission(s),
        );
        // Take best score
        const bestSub = bestBySubmissionScore(subs);

        return {
          quiz_id: quiz.id,
          title: quiz.title,
          max_score: quiz.max_score,
          submitted: !!bestSub,
          score: bestSub ? Number(bestSub.total_score) : null,
          percentage: bestSub ? Number(bestSub.percentage) : null,
          passed: bestSub?.passed || null,
        };
      });

      // Totals count marked work only: a graded assignment, a submitted quiz
      // (its best attempt) and a recorded mark. Work not handed in or not
      // graded yet is "no mark yet", not a zero -- counting its max score
      // pulled a student's average far below the marks they were shown.
      const pointsOf = (grade: unknown) =>
        String(grade).includes("/") ? parseFloat(String(grade).split("/")[0]) : Number(grade);

      let assignmentsPoints = 0;
      let assignmentsMaxPoints = 0;
      studentAssignments.forEach((a) => {
        if (!a.counts_to_final || !a.submitted || a.grade === null || a.grade === undefined) return;
        const max = Number(a.max_score);
        const points = pointsOf(a.grade);
        if (!(max > 0) || isNaN(points)) return;
        assignmentsMaxPoints += max;
        assignmentsPoints += points;
      });

      let quizzesPoints = 0;
      let quizzesMaxPoints = 0;
      studentQuizzes.forEach((q) => {
        const max = Number(q.max_score);
        if (!q.submitted || !(max > 0)) return;
        quizzesMaxPoints += max;
        quizzesPoints += Number(q.score) || 0;
      });

      let assessmentsPoints = 0;
      let assessmentsMaxPoints = 0;
      studentAssessments.forEach((a) => {
        if (!a.counts_to_final || !a.recorded || a.max_score <= 0) return;
        assessmentsMaxPoints += a.max_score;
        assessmentsPoints += Number(a.score) || 0;
      });

      const percentOf = (points: number, max: number) => (max > 0 ? (points / max) * 100 : 0);
      const totalPointsEarned = assignmentsPoints + quizzesPoints + assessmentsPoints;
      const totalMaxPoints = assignmentsMaxPoints + quizzesMaxPoints + assessmentsMaxPoints;
      const totalPercentage = percentOf(totalPointsEarned, totalMaxPoints);
      const assignmentPercentage = percentOf(assignmentsPoints, assignmentsMaxPoints);
      const quizPercentage = percentOf(quizzesPoints, quizzesMaxPoints);
      const assessmentPercentage = percentOf(assessmentsPoints, assessmentsMaxPoints);

      const weighted = weightedSubjectMark(weighting, Number(courseId), [
        ...studentAssignments
          .filter((a) => a.counts_to_final && a.submitted && a.grade != null)
          .map((a) => ({ type: "assignment" as const, id: a.assignment_id, component: "assignment", raw: pointsOf(a.grade), max: Number(a.max_score) })),
        ...studentQuizzes
          .filter((q) => q.submitted)
          .map((q) => ({ type: "quiz" as const, id: q.quiz_id, component: "quiz", raw: Number(q.score) || 0, max: Number(q.max_score) })),
        ...studentAssessments
          .filter((a: any) => a.counts_to_final && a.recorded)
          .map((a: any) => ({ type: "manual" as const, id: a.assessment_id, component: a.assessment_type || "manual", raw: Number(a.score) || 0, max: Number(a.max_score) })),
      ]);

      return {
        student: {
          id: student.id,
          name: `${student.first_name} ${student.last_name}`,
          email: student.email,
          profile_image: student.profile_image,
          inactive: !!student.inactive,
        },
        assignments: studentAssignments,
        quizzes: studentQuizzes,
        assessments: studentAssessments,
        summary: {
          total_points_earned: totalPointsEarned,
          total_max_points: totalMaxPoints,
          // Weighted like the report card when the subject maps its work; else the points total.
          total_percentage: Math.round((weighted ? weighted.percentage : totalPercentage) * 100) / 100,
          points_percentage: Math.round(totalPercentage * 100) / 100,
          weighting: weighted ? "report_card" : "points",
          assignment_percentage: Math.round(assignmentPercentage * 100) / 100,
          quiz_percentage: Math.round(quizPercentage * 100) / 100,
          assessment_percentage: Math.round(assessmentPercentage * 100) / 100,
        },
      };
    });

    // An inactive student stays on the sheet only with something to show
    // (a submission, a quiz attempt or a recorded mark), after the active ones.
    const hasMarks = (row: (typeof studentsWithGrades)[number]) =>
      row.assignments.some((a) => a.submitted) ||
      row.quizzes.some((q) => q.submitted) ||
      row.assessments.some((a: any) => a.recorded);
    const sheet = studentsWithGrades.filter((row) => !row.student.inactive || hasMarks(row));
    sheet.sort((a, b) => Number(a.student.inactive) - Number(b.student.inactive));

    // Scope to own grades only if the caller lacks the broader view-all permission
    let responseData = sheet;
    if (!req.user?.permissions?.has("COURSES_VIEW_GRADES")) {
      // Find the student in the list (using MIS ID or User ID logic)
      // The enrolledStudents list comes from MIS and uses MIS IDs usually,
      // but let's check how we mapped it.
      // In getCourse, we mapped MIS data. Here we are using raw MIS response data.
      // The student structure from MIS has 'id' which is likely the MIS User ID.
      // And req.user.mis_user_id should match it.

      const studentMisId = req.user.mis_user_id;

      if (studentMisId) {
        responseData = responseData.filter(
          (s) => String(s.student.id) === String(studentMisId),
        );
      } else {
        // Fallback: try matching by email if MIS ID is missing (shouldn't happen in prod but safe dev)
        responseData = responseData.filter(
          (s) => s.student.email === req.user?.email,
        );
      }
    }

    res.status(200).json({
      success: true,
      data: {
        course_id: courseId,
        students: responseData,
        // How "overall" is worked out: like the report card (this term's mapping) or the points total.
        weighting: { mapped: subjectIsMapped(weighting, Number(courseId)), builder: weighting.grading.builder, term: weighting.term, academic_year: weighting.academicYear },
        assignments: assignments.map((a) => ({
          id: a.id,
          title: a.title,
          max_score: a.max_score,
          date: a.due_date ?? null,
          counts_to_final: a.marks_scope !== "part_of",
          part_of_title: a.part_of_title ?? null,
        })),
        quizzes: quizzesWithMaxScore.map((q) => ({
          id: q.id,
          title: q.title,
          max_score: q.max_score,
          date: q.date ?? null,
        })),
        assessments: manualAssessments.map((a) => ({
          id: a.id,
          title: a.title,
          assessment_type: a.assessment_type,
          assessment_number: a.assessment_number,
          assessment_date: a.assessment_date,
          counts_to_final: a.add_to_final_grade,
          max_score: Number(a.max_score) || 0,
        })),
      },
    });
  } catch (error: any) {
    console.error(
      "Get course grades error:",
      error.response?.data || error.message,
    );
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// @desc    Get overall grades for all enrolled courses
// @route   GET /api/courses/my-grades
// @access  Private (Student only)
export const getStudentOverallGrades = async (req: Request, res: Response) => {
  try {
    const token = getMisToken(req);

    if (!token) {
      return res
        .status(401)
        .json({ success: false, message: "Authentication required" });
    }

    if (!req.user?.permissions?.has("COURSES_VIEW_OWN_GRADES")) {
      return res
        .status(403)
        .json({ success: false, message: "Not authorized." });
    }

    const studentMisId = req.user.mis_user_id;
    if (!studentMisId) {
      return res
        .status(400)
        .json({ success: false, message: "Student MIS ID found" });
    }

    // 1. Fetch enrolled subjects from MIS, scoped to the selected academic
    // year (without academic_year_id, MIS returns every enrollment the
    // student has ever had, across every year).
    const yearId = await resolveAcademicYearId(req);
    const endpoint = `/academics/students/${studentMisId}/enrolled-subjects`;
    const response = await axios.get(
      `${process.env.NGA_MIS_BASE_URL}${endpoint}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        params: yearId ? { academic_year_id: yearId } : {},
      },
    );

    if (!response.data.success) {
      return res
        .status(500)
        .json({ success: false, message: "Failed to fetch enrolled courses" });
    }

    const subjects = response.data.data || [];
    const courseIds = subjects.map((s: any) => s.id || s.subject_id);

    if (courseIds.length === 0) {
      return res.status(200).json({ success: true, data: [] });
    }

    // 2. Fetch Assignments and Quizzes, scoped to the selected term so grades
    // from other terms don't get mixed into this year's overall grade.
    const termId = await resolveAcademicTermId(req);
    const termWhere = termId
      ? { [Op.or]: [{ academic_term_id: termId }, { academic_term_id: null }] }
      : {};

    const assignments = await Assignment.findAll({
      where: {
        course_id: {
          [Op.in]: courseIds,
        },
        ...COUNTED_MARKS,
        // Drafts and removed work are not the student's work to see.
        status: { [Op.in]: ["published", "completed"] },
        ...termWhere,
      },
      attributes: ["id", "course_id", "max_score", "title", "due_date"],
    });

    // Fetch quizzes with questions to calculate total points
    const quizzes = (await Quiz.findAll({
      where: {
        course_id: {
          [Op.in]: courseIds,
        },
        status: { [Op.in]: ["published", "completed"] },
        ...termWhere,
      },
      attributes: ["id", "course_id", "title", "start_date", "end_date"],
      include: [
        {
          model: QuizQuestion,
          as: "quizQuestions",
          attributes: ["points"],
        },
      ],
    })) as any[];

    // 3. Fetch Submissions
    const assignmentIds = assignments.map((a) => a.id);
    const quizIds = quizzes.map((q) => q.id);

    const submissions = await Submission.findAll({
      where: {
        assignment_id: {
          [Op.in]: assignmentIds,
        },
        student_id: req.user.id,
        status: { [Op.ne]: "draft" },
      },
      attributes: ["assignment_id", "grade"],
    });

    const quizSubmissions = (await QuizSubmission.findAll({
      where: {
        quiz_id: {
          [Op.in]: quizIds,
        },
        student_id: req.user.id,
        // Finished attempts only; an in-progress or abandoned attempt is no mark.
        status: { [Op.in]: ["completed", "timed_out"] },
      },
      attributes: ["quiz_id", "total_score", "grade_status"],
    })) as any[];

    // 3b. Fetch the marks the student's teachers recorded by hand (class work,
    // homework, midterms, CA exams…). Without these the "Academic Performance"
    // page only ever reflected online work, so a student whose subject is
    // assessed entirely offline saw a permanent 0%.
    const { assessments: manualAssessments, scoresByAssessment } =
      await fetchManualAssessments(req, courseIds, [
        studentMisId,
        req.user.id,
      ]);

    // Overall per subject the report card's way when the subject maps its
    // work this term (mapped categories, kinds of work, builder weights).
    const weighting = await loadWeightingForRequest(req, courseIds.map(Number).filter((n: number) => !isNaN(n)));

    // 4. Aggregate
    const reportCards = subjects.map((subject: any) => {
      const courseId = subject.id || subject.subject_id;
      const courseName = subject.name || subject.subject_name;
      const courseCode = subject.code || subject.subject_code;

      const courseAssignments = assignments.filter(
        (a) => String(a.course_id) === String(courseId),
      );
      const courseQuizzes = quizzes.filter(
        (q) => String(q.course_id) === String(courseId),
      );
      const courseAssessments = manualAssessments
        .filter((a) => String(a.course_id) === String(courseId))
        .map((a) =>
          buildManualAssessmentRow(a, scoresByAssessment, [
            studentMisId,
            req.user!.id,
          ]),
        );

      // One row per thing that can carry a mark, whatever kind it is. The
      // page reads only this, so assignments, quizzes and teacher-recorded
      // marks are presented (and counted) identically.
      const now = Date.now();
      const items = [
        ...courseAssignments.map((a) => {
          // Best graded submission (a resubmission may be graded higher).
          const subs = submissions.filter((s) => s.assignment_id === a.id);
          const scoreOf = (g: any) =>
            g === null || g === undefined ? null : Number(String(g).includes("/") ? String(g).split("/")[0] : g);
          const sub = subs.reduce<any>((best, s) => {
            const v = scoreOf(s.grade);
            const b = best ? scoreOf(best.grade) : null;
            return v !== null && !isNaN(v) && (b === null || isNaN(b) || v > b) ? s : best ?? s;
          }, null);
          const score = sub ? scoreOf(sub.grade) : null;
          const due = (a as any).due_date ?? null;
          return {
            kind: "assignment" as const,
            id: a.id,
            title: a.title,
            maxScore: Number(a.max_score) || 0,
            score: score !== null && !isNaN(score) ? score : null,
            marked: score !== null && !isNaN(score),
            submitted: !!sub,
            date: due,
            // Only work whose deadline has passed and was never handed in is a
            // real problem; everything else is simply not due yet.
            overdue: !sub && !!due && new Date(due).getTime() < now,
            countsToFinal: true,
          };
        }),
        ...courseQuizzes.map((q: any) => {
          // Best finished attempt; one still waiting for a teacher's mark doesn't count yet.
          const graded = quizSubmissions.filter(
            (s) => s.quiz_id === q.id && s.grade_status !== "pending",
          );
          const sub = graded.reduce<any>(
            (best, s) => (!best || Number(s.total_score) > Number(best.total_score) ? s : best),
            null,
          );
          const maxScore = Array.isArray(q.quizQuestions)
            ? q.quizQuestions.reduce(
                (sum: number, question: any) => sum + (Number(question.points) || 0),
                0,
              )
            : 0;
          const closed = q.end_date ? new Date(q.end_date).getTime() < now : false;
          return {
            kind: "quiz" as const,
            id: q.id,
            title: q.title,
            maxScore,
            score: sub ? Number(sub.total_score) || 0 : null,
            marked: !!sub,
            submitted: quizSubmissions.some((s) => s.quiz_id === q.id),
            date: q.end_date ?? q.start_date ?? null,
            overdue: !quizSubmissions.some((s) => s.quiz_id === q.id) && closed,
            countsToFinal: true,
          };
        }),
        ...courseAssessments.map((a) => ({
          kind: "manual" as const,
          id: a.assessment_id,
          title: a.title,
          assessmentType: a.assessment_type,
          assessmentNumber: a.assessment_number,
          maxScore: a.max_score,
          score: a.score,
          marked: a.recorded,
          submitted: a.recorded,
          date: a.assessment_date,
          overdue: false,
          countsToFinal: a.counts_to_final,
        })),
      ];

      // Only marked work counts. Folding in un-marked items would report a
      // student who has sat one of five tests as though they had failed the
      // other four, which is the opposite of the truth — the pending ones are
      // surfaced separately instead.
      let totalMaxPoints = 0;
      let totalPointsEarned = 0;
      for (const item of items) {
        if (!item.countsToFinal || !item.marked || item.maxScore <= 0) continue;
        totalMaxPoints += item.maxScore;
        totalPointsEarned += Number(item.score) || 0;
      }

      const pointsPercentage =
        totalMaxPoints > 0 ? (totalPointsEarned / totalMaxPoints) * 100 : 0;
      const weighted = weightedSubjectMark(
        weighting,
        Number(courseId),
        items
          .filter((i) => i.countsToFinal && i.marked && i.maxScore > 0)
          .map((i) => ({
            type: i.kind,
            id: Number(i.id),
            component: i.kind === "manual" ? (i as any).assessmentType || "manual" : i.kind,
            raw: Number(i.score) || 0,
            max: i.maxScore,
          })),
      );
      const percentage = weighted ? weighted.percentage : pointsPercentage;

      const markedCount = items.filter((i) => i.marked).length;
      const status =
        markedCount === 0 ? "No Grade" : percentage >= 50 ? "Passing" : "Failing";

      return {
        courseId,
        courseName,
        code: courseCode,
        totalMaxPoints,
        totalPointsEarned: Math.round(totalPointsEarned * 100) / 100,
        percentage: Math.round(percentage * 100) / 100,
        pointsPercentage: Math.round(pointsPercentage * 100) / 100,
        // "report_card": weighted like the report card; "points": all marks added up.
        weighting: weighted ? "report_card" : "points",
        status,
        items,
        markedCount,
        pendingCount: items.length - markedCount,
        overdueCount: items.filter((i) => i.overdue).length,
        assignmentsCompleted: items.filter((i) => i.kind === "assignment" && i.submitted).length,
        totalAssignments: courseAssignments.length,
        quizzesCompleted: items.filter((i) => i.kind === "quiz" && i.submitted).length,
        totalQuizzes: courseQuizzes.length,
        assessmentsRecorded: items.filter((i) => i.kind === "manual" && i.marked).length,
        totalAssessments: courseAssessments.length,
      };
    });

    res.status(200).json({
      success: true,
      data: reportCards,
    });
  } catch (error: any) {
    return handleMisError(error, res, "Get student overall grades error");
  }
};
