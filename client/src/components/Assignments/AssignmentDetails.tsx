import { MarksLockBanner } from "../ui/MarksLock";
import { useMarksLock } from "../../hooks/useMarksLock";
import { MarksScopeBadge, MarksScopeMenu } from "./MarksScope";
import React, { useState, useEffect, useCallback } from "react";
import { AiModeBadge } from "../ai/AiControls";
import { LearningOutcomesPanel } from "../competency/LearningOutcomesPanel";
import { motion, AnimatePresence } from "framer-motion";
import { useParams, useNavigate, Link } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import type { AppDispatch, RootState } from "../../store";
import { fetchCourses } from "../../store/slices/courseSlice";
import api, { isAxiosError } from "../../utils/axiosConfig";
import { useAuth } from "../../contexts/AuthContext";
import { usePermissions } from "../../hooks/usePermissions";
import SubmissionModal from "./SubmissionModal";
import AssignmentHeader from "./AssignmentHeader";
import SubmissionList from "./SubmissionList";
import { toast } from "react-toastify";
import AssignmentForm from "./AssignmentForm";
import SubmissionDetailsModal from "./SubmissionDetailsModal";
import FilePreviewModal from "../Submissions/FilePreviewModal";
import { type SubmissionItemInterface } from "./SubmissionSummaryItem";
import { type RubricCriterion } from "./AssignmentCard";
import { Award, Target, ArrowLeft } from "lucide-react";
import SubmitProjectCard from "../Projects/SubmitProjectCard";
import LinkedProjectsPanel from "../Projects/LinkedProjectsPanel";
import { assignmentAllowsProject } from "../../services/projectsApi";
import { gradingWorkspaceHref } from "../../services/practicalsApi";
import type { TmcodeSettings, WorkspaceRow } from "../../services/tmcodeAssignmentsApi";
import YourWorkCard from "../code/YourWorkCard";
import TmcodeWorkspacesPanel from "./tmcode/TmcodeWorkspacesPanel";
import {
  formatDateTimeLocal,
  parseLocalDateTimeToUTC,
  formatUTCToLocalDateTime,
} from "../../utils/dateUtils";

export const getSubmissionStatusColor = (status: string) => {
  switch (status) {
    case "submitted":
      return "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-900/20 dark:text-blue-400 dark:border-blue-800";
    case "graded":
      return "bg-green-50 text-green-700 border-green-200 dark:bg-green-900/20 dark:text-green-400 dark:border-green-800";
    case "pending":
      return "bg-gray-50 text-gray-700 border-gray-200 dark:bg-gray-800 dark:text-gray-300 dark:border-gray-700";
    default:
      return "bg-gray-50 text-gray-700 border-gray-200 dark:bg-gray-800 dark:text-gray-300 dark:border-gray-700";
  }
};

interface Attachment {
  name: string;
  url: string;
  type: string;
  size?: number;
}

interface Assignment {
  id: string;
  title: string;
  description: string;
  due_date: string;
  max_score: string;
  submission_type: string;
  allowed_file_types: string;
  rubric: RubricCriterion[] | string | null;
  course_id: string;
  created_by: string;
  /** server-computed: creator or super admin (see server utils/ownership.ts) */
  can_manage?: boolean;
  /** server-computed: any teacher of the subject, the creator or a super admin (server utils/gradingAccess.ts) */
  can_grade?: boolean;
  /** AI for students working on it (AI usage control). */
  ai_mode?: "off" | "hints" | "full";
  marks_scope?: "counted" | "part_of";
  part_of_title?: string | null;
  attachments?: Attachment[];
  createdAt: string;
  updatedAt: string;
  creator?: {
    id: string;
    first_name: string;
    last_name: string;
  };
  course?: {
    id: string;
    code: string;
    title: string;
  };
  submissions: SubmissionItemInterface[];
  status?: "draft" | "published";
  /** TMCode practical settings (null = not a TMCode assignment). */
  tmcode?: TmcodeSettings | null;
}

const AssignmentDetails = () => {
  const { assignmentId } = useParams<{ assignmentId: string }>();
  const navigate = useNavigate();
  const dispatch = useDispatch<AppDispatch>();
  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const [submissions, setSubmissions] = useState<SubmissionItemInterface[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmissionsLoading, setIsSubmissionsLoading] = useState(true);
  const lastFetchedId = React.useRef<string | null>(null);
  const [activeTab, setActiveTab] = useState<"details" | "submissions">(
    "submissions",
  );
  const { user } = useAuth();
  const { can, canManageOwned } = usePermissions();
  const { courses } = useSelector(
    (state: RootState) => state.course || { courses: [] },
  );

  // Find course in redux if not provided by assignment object
  const reduxCourse = courses.find(
    (c) => c.id.toString() === assignment?.course_id.toString(),
  );

  const displayCourse =
    assignment?.course ||
    (reduxCourse
      ? {
          id: reduxCourse.id.toString(),
          code: reduxCourse.code,
          title: reduxCourse.title,
        }
      : undefined);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [isDetailsModalOpen, setIsDetailsModalOpen] = useState(false);
  const [selectedSubmission, setSelectedSubmission] =
    useState<SubmissionItemInterface | null>(null);
  const [workspacesKey, setWorkspacesKey] = useState(0);

  // Add new file state
  const [newFiles, setNewFiles] = useState<File[]>([]);

  // Update editFormData to include attachments
  const [editFormData, setEditFormData] = useState<{
    title: string;
    description: string;
    due_date: string;
    max_score: string;
    submission_type: string;
    allowed_file_types: string;
    rubric: RubricCriterion[] | string;
    status: string;
    attachments?: Attachment[];
  }>({
    title: "",
    description: "",
    due_date: "",
    max_score: "",
    submission_type: "both",
    allowed_file_types: "",
    rubric: [],
    status: "draft",
    attachments: [],
  });
  const [previewFile, setPreviewFile] = useState<{
    url: string;
    name: string;
  } | null>(null);

  const parsedRubric = React.useMemo(() => {
    if (!assignment?.rubric) return [];
    if (typeof assignment.rubric === "string") {
      try {
        return JSON.parse(assignment.rubric) as RubricCriterion[];
      } catch (e) {
        return [];
      }
    }
    return assignment.rubric as RubricCriterion[];
  }, [assignment?.rubric]);

  const handleInputChange = (
    e: React.ChangeEvent<
      HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
    >,
  ) => {
    const { name, value } = e.target;
    setEditFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      setNewFiles((prev) => [...prev, ...Array.from(e.target.files!)]);
    }
  };

  const handleRemoveNewFile = (index: number) => {
    setNewFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const handleRemoveExistingAttachment = (index: number) => {
    setEditFormData((prev) => ({
      ...prev,
      attachments: prev.attachments
        ? prev.attachments.filter((_, i) => i !== index)
        : [],
    }));
  };

  const formatDate = (dateString: string) => {
    return formatDateTimeLocal(dateString);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignment) return;
    try {
      const utcDueDate = parseLocalDateTimeToUTC(editFormData.due_date);
      // Format as YYYY-MM-DDTHH:mm string for backend validation
      const formattedDate = utcDueDate.toISOString().slice(0, 16);

      const formData = new FormData();
      formData.append("title", editFormData.title);
      formData.append("description", editFormData.description);
      formData.append("due_date", formattedDate);
      formData.append("max_score", editFormData.max_score);
      formData.append("submission_type", editFormData.submission_type);
      const allowedFileTypesArray = Array.isArray(
        editFormData.allowed_file_types,
      )
        ? editFormData.allowed_file_types
        : editFormData.allowed_file_types
            .split(",")
            .map((t) => t.trim().toLowerCase())
            .filter((t) => t !== "");
      formData.append(
        "allowed_file_types",
        JSON.stringify(allowedFileTypesArray),
      );
      formData.append("rubric", JSON.stringify(editFormData.rubric));
      formData.append("status", editFormData.status);

      // Add existing attachments
      if (editFormData.attachments) {
        formData.append(
          "existing_attachments",
          JSON.stringify(editFormData.attachments),
        );
      }

      // Add new files
      if (newFiles.length > 0) {
        newFiles.forEach((file) => {
          formData.append("attachments", file);
        });
      }

      const response = await api.put(`/assignments/${assignment.id}`, formData);
      setAssignment(response.data.data);
      toast.success("Assignment updated successfully!");
      setIsEditing(false);
      fetchAssignment();
      setNewFiles([]);
    } catch (error: any) {
      console.error("Error updating assignment:", error);
      toast.error(
        error.response?.data?.message || "Failed to update assignment",
      );
    }
  };

  const fetchAssignment = useCallback(async () => {
    try {
      const response = await api.get(`/assignments/${assignmentId}`);
      const data = response.data.data || response.data;
      setAssignment(data);
      // Initialize edit form data
      setEditFormData({
        title: data.title,
        description: data.description,
        due_date: data.due_date ? formatUTCToLocalDateTime(data.due_date) : "",
        max_score: data.max_score.toString(),
        submission_type: data.submission_type,
        allowed_file_types: Array.isArray(data.allowed_file_types)
          ? data.allowed_file_types.join(", ")
          : data.allowed_file_types || "",
        rubric: data.rubric || "",
        status: data.status || "draft",
        attachments: data.attachments || [],
      });
    } catch (error) {
      console.error("Error fetching assignment:", error);
    } finally {
      setIsLoading(false);
    }
  }, [assignmentId]);

  const fetchSubmissions = useCallback(async () => {
    setIsSubmissionsLoading(true);
    try {
      const response = await api.get(
        `/assignments/${assignmentId}/submissions`,
      );
      setSubmissions(response.data.data || response.data);
    } catch (error) {
      console.error("Error fetching submissions:", error);
      if (isAxiosError(error) && error.response?.status === 403) {
        setSubmissions([]);
      } else {
        setSubmissions([]);
      }
    } finally {
      setIsSubmissionsLoading(false);
    }
  }, [assignmentId]);

  const userSubmission = () =>
    submissions?.find(
      (submission) =>
        (submission.student?.id?.toString() ||
          submission.student_id?.toString()) === user?.id?.toString(),
    );

  const isStudent = can("SUBMISSIONS_CREATE");
  const dueDate = assignment ? new Date(assignment.due_date) : null;
  const isOverdue = dueDate
    ? (() => {
        const nowUTC = Date.now();
        const dueUTC = dueDate.getTime();
        return dueUTC < nowUTC;
      })()
    : false;

  // Only published assignments can be submitted; completed/draft are closed
  // Project-only assignments are submitted from the "Submit a project" card.
  const canSubmit =
    assignment?.submission_type !== "project" &&
    isStudent &&
    !userSubmission() &&
    !!user &&
    assignment?.status === "published";
  // Only the assignment's creator or a super admin may edit it or change its
  // status; any teacher of its subject may grade its submissions.
  const canViewAllSubmissions = can(["ASSIGNMENTS_VIEW_SUBMISSIONS", "SUBMISSIONS_VIEW_ALL"]);
  // Marks on approved/published report cards: the assignment itself is closed,
  // and so is the mark of each student whose card holds it.
  const { lock, localLocked, misLocked } = useMarksLock("assignment", Number(assignmentId), canViewAllSubmissions);
  const submissionLocked = (s: unknown) => {
    const x = s as { _isPlaceholder?: boolean; student_id?: unknown; student?: { id?: unknown } } | null;
    const id = x?.student?.id ?? x?.student_id;
    return x?._isPlaceholder ? misLocked(id) : localLocked(id);
  };
  const canManageAssignment =
    !lock &&
    can("ASSIGNMENTS_EDIT") &&
    (assignment?.can_manage ??
      canManageOwned(assignment?.created_by, "ASSIGNMENTS_MANAGE_ANY"));
  const canGradeSubmissions =
    can("SUBMISSIONS_GRADE") &&
    (assignment?.can_grade ??
      canManageOwned(assignment?.created_by, "ASSIGNMENTS_MANAGE_ANY"));

  const isTmcode = !!assignment?.tmcode?.kind;

  // TMCode work (a TMCode practical, a project-only assignment, or a
  // submission that is a TMCode project) is graded in the full-screen
  // grading workspace, which shows the project, not in the generic dialog.
  const gradesInWorkspace = (submission?: unknown) =>
    canGradeSubmissions &&
    (isTmcode ||
      String(assignment?.submission_type ?? "").toLowerCase() === "project" ||
      !!(submission as { project_ref?: unknown } | undefined)?.project_ref);
  const openGradingWorkspace = (studentId?: number | null) =>
    navigate(gradingWorkspaceHref("assignment", Number(assignment?.id), { studentId: studentId ?? null }));

  // Grade from the Workspaces panel: in the grading workspace for a student
  // with a Task Mentor account, else through the existing grading dialog
  // (the roster placeholder, keyed by MIS id).
  const gradeWorkspace = (row: WorkspaceRow) => {
    if (row.user.id != null && gradesInWorkspace()) {
      openGradingWorkspace(row.user.id);
      return;
    }
    const match =
      (row.submission_id != null && submissions.find((s) => String(s.id) === String(row.submission_id))) ||
      (row.user.id != null &&
        submissions.find((s) => !(s as any)._isPlaceholder && String(s.student?.id ?? s.student_id) === String(row.user.id))) ||
      (row.user.mis_user_id != null &&
        submissions.find((s) => (s as any)._isPlaceholder && String(s.student?.id) === String(row.user.mis_user_id))) ||
      null;
    if (!match) {
      toast.info("This student's submission isn't loaded yet. Refresh the page and try again.");
      return;
    }
    setSelectedSubmission(match);
    setIsDetailsModalOpen(true);
  };

  const handleStatusChange = useCallback(
    async (
      assignmentId: string,
      status: "draft" | "published" | "completed" | "removed",
    ) => {
      try {
        await api.patch(`/assignments/${assignmentId}/status`, {
          status,
        });
        toast.success("Assignment status updated successfully!");
        fetchAssignment();
      } catch (error: any) {
        console.error("Error updating assignment status:", error);
        toast.error(
          error.response?.data?.message || "Failed to update assignment status",
        );
      }
    },
    [fetchAssignment],
  );

  const handleGradeSubmission = useCallback(
    async (
      submissionId: string,
      score: number,
      feedback: string,
      rubricScores?: Record<number, number>,
    ) => {
      try {
        const isPlaceholder = !submissionId || (selectedSubmission as any)?._isPlaceholder;
        if (isPlaceholder) {
          // Student hasn't submitted — create a graded record directly
          await api.post(`/assignments/${assignmentId}/grade-student`, {
            student_mis_id: selectedSubmission?.student?.id,
            student_email: selectedSubmission?.student?.email,
            score,
            feedback,
            rubric_scores: rubricScores,
          });
        } else {
          await api.patch(`/submissions/${submissionId}/grade`, {
            score,
            maxScore: parseFloat(assignment!.max_score),
            feedback,
            rubricScores,
          });
        }
        await fetchSubmissions();
        setWorkspacesKey((k) => k + 1);
      } catch (error) {
        console.error("Error grading submission:", error);
        throw error;
      }
    },
    [assignment, assignmentId, selectedSubmission, fetchSubmissions],
  );

  // A draft the student never handed in: submit it for them, then grade.
  const handleMarkSubmitted = useCallback(async () => {
    const studentId = selectedSubmission?.student_id ?? (selectedSubmission as any)?.student?.id;
    await api.post(`/assignments/${assignmentId}/students/${studentId}/mark-submitted`);
    setSelectedSubmission((s) => (s ? ({ ...s, status: "submitted" } as typeof s) : s));
    await fetchSubmissions();
    setWorkspacesKey((k) => k + 1);
  }, [assignmentId, selectedSubmission, fetchSubmissions]);

  useEffect(() => {
    if (lastFetchedId.current === assignmentId) return;
    
    const loadData = async () => {
      await Promise.all([fetchAssignment(), fetchSubmissions()]);
      lastFetchedId.current = assignmentId || null;
    };

    loadData();

    if (courses.length === 0) {
      dispatch(fetchCourses());
    }
  }, [
    assignmentId,
    fetchAssignment,
    fetchSubmissions,
    dispatch,
    courses.length,
  ]);

  // Modern Loading State
  if (isLoading) {
    return (
      <div className="min-h-[80vh] flex items-center justify-center bg-gray-50 dark:bg-gray-900">
        <div className="bg-card-light dark:bg-card-dark/30 rounded-2xl shadow-sm border border-white dark:border-border-dark/30 p-8">
          <div className="flex flex-col items-center gap-4">
            <div className="relative">
              <div className="w-16 h-16 border-4 border-gray-200 dark:border-gray-700 rounded-full animate-pulse"></div>
              <div className="absolute inset-0 w-16 h-16 border-4 border-transparent border-t-gray-600 dark:border-t-gray-400 rounded-full animate-spin"></div>
            </div>
            <div className="text-center">
              <h3 className="text-lg font-semibold text-text-primary-light dark:text-text-primary-dark">
                Loading Assignment
              </h3>
              <p className="text-sm text-text-secondary-light dark:text-text-secondary-dark mt-1">
                Please wait while we fetch the assignment details...
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Modern Error State
  if (!assignment) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900">
        <div className="bg-card-light dark:bg-card-dark/30 rounded-2xl shadow-sm border border-white dark:border-border-dark/30 p-8 max-w-md w-full mx-4">
          <div className="flex flex-col items-center gap-6 text-center">
            <div className="w-20 h-20 bg-gray-100 dark:bg-gray-700 rounded-2xl flex items-center justify-center">
              <svg
                className="w-10 h-10 text-text-secondary-light dark:text-text-secondary-dark/70"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                />
              </svg>
            </div>
            <div>
              <h3 className="text-xl font-semibold text-text-primary-light dark:text-text-primary-dark mb-2">
                Assignment Not Found
              </h3>
              <p className="text-text-secondary-light dark:text-text-secondary-dark mb-6">
                The assignment you're looking for doesn't exist or has been
                removed.
              </p>
              <Link
                to="/courses"
                className="inline-flex items-center px-6 py-3 bg-gray-900 hover:bg-gray-800 dark:bg-gray-100 dark:hover:bg-gray-200 text-white dark:text-gray-900 font-medium rounded-full transition-colors"
              >
                <svg
                  className="w-5 h-5 mr-2"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M10 19l-7-7m0 0l7-7m-7 7h18"
                  />
                </svg>
                Back to Courses
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen">
      <div className="space-y-4 pb-10">
        {/* Back — returns to wherever the user actually came from (Grades,
            the Report Card Builder, Course Details…), not a fixed page. */}
        <button
          onClick={() => navigate(-1)}
          className="inline-flex items-center gap-2 px-3 py-2 bg-white/80 dark:bg-gray-800/80 hover:bg-white dark:hover:bg-gray-800 border border-gray-200/50 dark:border-gray-700/50 rounded-full shadow-sm hover:shadow-md transition-all duration-200 text-text-secondary-light dark:text-text-secondary-dark hover:text-gray-900 dark:hover:text-white"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span className="text-xs font-medium">Back</span>
        </button>

        <MarksLockBanner lock={lock} />

        {/* Clean Header */}
        <div className="bg-card-light dark:bg-card-dark/30 rounded-2xl shadow-sm border border-white dark:border-border-dark/30 overflow-hidden">
          <AssignmentHeader
            assignment={{
              ...assignment,
              course: displayCourse,
            }}
            formatDate={formatDate}
            isOverdue={isOverdue}
            canManageAssignment={canManageAssignment}
            onStatusChange={handleStatusChange}
          />

          {(canManageAssignment || canGradeSubmissions) && (
            <div className="flex flex-wrap items-center gap-2 px-6 pt-1">
              <AiModeBadge mode={assignment.ai_mode} />
              {canManageAssignment ? (
                <MarksScopeMenu
                  align="left"
                  assignmentId={assignment.id}
                  scope={assignment.marks_scope}
                  partOfTitle={assignment.part_of_title}
                  onChanged={(scope, title) =>
                    setAssignment((prev) => (prev ? { ...prev, marks_scope: scope, part_of_title: title } : prev))
                  }
                />
              ) : (
                <MarksScopeBadge scope={assignment.marks_scope} partOfTitle={assignment.part_of_title} />
              )}
            </div>
          )}
          {!(canManageAssignment || canGradeSubmissions) && assignment.marks_scope === "part_of" && (
            <div className="px-6 pt-1">
              <MarksScopeBadge scope={assignment.marks_scope} partOfTitle={assignment.part_of_title} />
            </div>
          )}

          {canGradeSubmissions && assignment?.id ? (
            <div className="px-6 pb-2 pt-2">
              <LearningOutcomesPanel taskType="assignment" taskId={Number(assignment.id)} />
            </div>
          ) : null}

          {/* Attachments Section */}
          {assignment?.attachments && assignment.attachments.length > 0 && (
            <div className="px-6 pb-6 pt-2">
              <h3 className="text-sm font-semibold text-text-primary-light dark:text-text-primary-dark mb-3">
                Attachments
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-2 gap-3">
                {assignment.attachments.map((file, index) => (
                  <button
                    key={index}
                    onClick={() => {
                      const baseUrl =
                        import.meta.env.VITE_API_BASE_URL ||
                        "http://localhost:5001";
                      const fullUrl = file.url.startsWith("http")
                        ? file.url
                        : `${baseUrl}${file.url.startsWith("/") ? "" : "/"}${file.url}`;
                      setPreviewFile({ url: fullUrl, name: file.name });
                    }}
                    className="flex items-center p-3 bg-gray-50 dark:bg-gray-800/50 border border-gray-100 dark:border-none rounded-2xl hover:bg-blue-50 dark:hover:bg-blue-900/20 transition-colors text-left group"
                  >
                    <div className="w-10 h-10 rounded-xl bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center text-blue-600 dark:text-blue-400 mr-3 group-hover:scale-110 transition-transform">
                      <svg
                        className="w-5 h-5"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13"
                        />
                      </svg>
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-text-primary-light dark:text-text-primary-dark truncate">
                        {file.name}
                      </p>
                      <p className="text-xs text-text-secondary-light dark:text-text-secondary-dark/70">
                        {file.size ? (file.size / 1024 / 1024).toFixed(2) : 0}{" "}
                        MB
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* TMCode practicals: students open it in TMCode; teachers follow
            every student's workspace and grade from it. */}
        {isTmcode && isStudent && !canViewAllSubmissions && (
          <YourWorkCard assignmentId={Number(assignment.id)} />
        )}
        {isTmcode && canViewAllSubmissions && (
          <TmcodeWorkspacesPanel
            assignmentId={Number(assignment.id)}
            refreshKey={workspacesKey}
            onGrade={canGradeSubmissions ? gradeWorkspace : undefined}
          />
        )}

        {/* TMCode Projects: students submit a project when the assignment
            accepts one; teachers see the projects linked to it. */}
        {!isTmcode &&
          isStudent &&
          !canViewAllSubmissions &&
          can("PROJECTS_USE") &&
          assignmentAllowsProject(assignment.submission_type) && (
            <SubmitProjectCard
              assignmentId={Number(assignment.id)}
              assignmentTitle={assignment.title}
              closed={isOverdue || assignment.status !== "published"}
              onSubmitted={fetchSubmissions}
            />
          )}
        {!isTmcode && canViewAllSubmissions && can("PROJECTS_MONITOR") && (
          <LinkedProjectsPanel
            activityType="assignment"
            activityId={Number(assignment.id)}
            collapsible={!assignmentAllowsProject(assignment.submission_type)}
          />
        )}

        {/* Clean Tab Navigation */}
        <div className="bg-card-light dark:bg-card-dark/30 rounded-2xl shadow-sm border border-white dark:border-border-dark/30 overflow-hidden">
          <div className="border-b mt-1 border-gray-200 dark:border-gray-800">
            <nav className="flex space-x-1 px-6">
              <button
                onClick={() => setActiveTab("submissions")}
                className={`py-3 px-6 border-b-2 rounded-t-2xl font-medium text-sm flex items-center gap-2 transition-colors ${
                  activeTab === "submissions"
                    ? "border-blue-500 text-blue-600 bg-blue-50/50 dark:bg-blue-900/10"
                    : "border-transparent text-text-secondary-light dark:text-text-secondary-dark hover:text-gray-900 dark:hover:text-gray-100"
                }`}
              >
                <svg
                  className="h-5 w-5"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                  />
                </svg>
                <span>Submissions</span>
                <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-gray-100 dark:bg-gray-800 text-text-secondary-light dark:text-text-secondary-dark">
                  {submissions.length}
                </span>
              </button>
              <button
                onClick={() => setActiveTab("details")}
                className={`py-3 px-6 border-b-2 rounded-t-2xl font-medium text-sm flex items-center gap-2 transition-colors ${
                  activeTab === "details"
                    ? "border-blue-500 text-blue-600 bg-blue-50/50 dark:bg-blue-900/10"
                    : "border-transparent text-text-secondary-light dark:text-text-secondary-dark hover:text-gray-900 dark:hover:text-gray-100"
                }`}
              >
                <svg
                  className="h-5 w-5"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                  />
                </svg>
                <span>Grading Criteria</span>
              </button>
            </nav>
          </div>

          {/* Tab Content */}
          <div className="p-6">
            <AnimatePresence mode="wait">
              {activeTab === "submissions" ? (
                <motion.div
                  key="submissions"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  transition={{ duration: 0.2 }}
                >
                  {isSubmissionsLoading ? (
                    <div className="flex flex-col items-center justify-center py-20 space-y-4">
                      <div className="relative">
                        <div className="w-12 h-12 border-4 border-blue-600/20 rounded-full" />
                        <div className="absolute inset-0 w-12 h-12 border-4 border-transparent border-t-blue-600 rounded-full animate-spin" />
                      </div>
                      <p className="text-sm font-bold text-gray-500 uppercase tracking-widest animate-pulse">
                        Retrieving Submissions...
                      </p>
                    </div>
                  ) : (
                    <SubmissionList
                      submissions={submissions}
                      assignment={{
                        id: assignment.id,
                        title: assignment.title,
                        due_date: assignment.due_date,
                        max_score: assignment.max_score,
                        submission_type: assignment.submission_type,
                        status: assignment.status,
                      }}
                      canSubmit={canSubmit}
                      canManageAssignment={canViewAllSubmissions}
                      isOverdue={isOverdue}
                      isStudent={isStudent}
                      userSubmission={userSubmission}
                      formatDate={formatDate}
                      getSubmissionStatusColor={getSubmissionStatusColor}
                      onViewDetails={(submission) => {
                        const studentId = Number((submission as any).student?.id ?? (submission as any).student_id);
                        if (!(submission as any)._isPlaceholder && studentId && gradesInWorkspace(submission)) {
                          openGradingWorkspace(studentId);
                          return;
                        }
                        setSelectedSubmission(submission);
                        setIsDetailsModalOpen(true);
                      }}
                      onOpenSubmissionModal={() => setIsModalOpen(true)}
                    />
                  )}
                </motion.div>
              ) : (
                <motion.div
                  key="details"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  transition={{ duration: 0.2 }}
                  className="space-y-8"
                >
                  {/* <div className="prose prose-blue dark:prose-invert max-w-none">
                    <h3 className="text-lg font-semibold text-text-primary-light dark:text-text-primary-dark mb-4">
                      Assignment Description
                    </h3>

                    <div className="prose prose-sm sm:prose-base max-w-none dark:prose-invert">
                      <div
                        className="assignment-description leading-relaxed text-black dark:text-white"
                        dangerouslySetInnerHTML={{
                          __html: assignment.description,
                        }}
                      />
                    </div>
                  </div> */}

                  {parsedRubric.length > 0 && (
                    <div className="space-y-6 pt-0 animate-in fade-in slide-in-from-bottom-4 duration-500 delay-150">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 bg-blue-50 dark:bg-blue-900/20 rounded-xl flex items-center justify-center text-blue-600 dark:text-blue-400">
                          <Award className="w-5 h-5" />
                        </div>
                        <div>
                          <h3 className="text-lg font-bold text-text-primary-light dark:text-text-primary-dark">
                            Grading Rubric
                          </h3>
                          <p className="text-xs text-gray-500 font-medium">
                            Evaluation criteria for this assignment
                          </p>
                        </div>
                      </div>

                      <div className="grid gap-4">
                        {parsedRubric.map((criterion, idx) => (
                          <div
                            key={idx}
                            className="group bg-gray-50 dark:bg-gray-800/50 rounded-2xl p-3 border border-transparent hover:border-gray-200 dark:hover:border-gray-700 transition-all"
                          >
                            <div className="flex items-start justify-between gap-4">
                              <div className="flex items-start gap-3">
                                <div className="mt-1 w-8 h-8 rounded-lg bg-white dark:bg-surface-dark shadow-sm flex items-center justify-center text-text-secondary-light dark:text-text-secondary-dark/60 group-hover:text-blue-500 transition-colors">
                                  <Target className="w-4 h-4" />
                                </div>
                                <div className="space-y-1">
                                  <h4 className="text-sm font-bold text-text-primary-light dark:text-text-primary-dark">
                                    {criterion.criteria}
                                  </h4>
                                  {criterion.description && (
                                    <p className="text-xs text-text-secondary-light dark:text-text-secondary-dark/70 leading-relaxed max-w-2xl">
                                      {criterion.description}
                                    </p>
                                  )}
                                </div>
                              </div>
                              <div className="bg-blue-100 dark:bg-blue-900/30 px-3 py-1.5 rounded-xl text-center min-w-[70px]">
                                <span className="text-xs font-bold text-blue-700 dark:text-blue-400">
                                  {criterion.max_score} pts
                                </span>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        {/* Modals */}
        <SubmissionModal
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
          assignment={{
            id: assignment.id,
            title: assignment.title,
            submission_type: assignment.submission_type,
            max_score: parseFloat(assignment.max_score),
            due_date: assignment.due_date,
            status: assignment.status,
            rubric: assignment.rubric,
            allowed_file_types: assignment.allowed_file_types,
          }}
          onSubmissionSuccess={() => {
            fetchAssignment();
            fetchSubmissions();
          }}
          existingSubmission={userSubmission()}
          isOverdue={isOverdue}
        />

        <AssignmentForm
          isOpen={isEditing}
          onClose={() => {
            setIsEditing(false);
            setNewFiles([]);
          }}
          editFormData={editFormData}
          onInputChange={handleInputChange}
          onSubmit={handleSubmit}
          newFiles={newFiles}
          onFileChange={handleFileChange}
          onRemoveNewFile={handleRemoveNewFile}
          onRemoveExistingAttachment={handleRemoveExistingAttachment}
        />

        {selectedSubmission && (
          <SubmissionDetailsModal
            isOpen={isDetailsModalOpen}
            onClose={() => setIsDetailsModalOpen(false)}
            submission={selectedSubmission}
            assignment={assignment}
            formatDate={formatDate}
            getSubmissionStatusColor={getSubmissionStatusColor}
            canManageAssignment={canGradeSubmissions && !submissionLocked(selectedSubmission)}
            marksLock={submissionLocked(selectedSubmission) ? lock : null}
            showGradingLockedNotice={canViewAllSubmissions && !canGradeSubmissions}
            onGradeSubmission={handleGradeSubmission}
            onMarkSubmitted={handleMarkSubmitted}
          />
        )}

        <FilePreviewModal
          isOpen={!!previewFile}
          onClose={() => setPreviewFile(null)}
          fileUrl={previewFile?.url || ""}
          fileName={previewFile?.name || ""}
        />
      </div>
    </div>
  );
};

export default React.memo(AssignmentDetails);
