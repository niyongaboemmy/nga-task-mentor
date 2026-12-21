import { useMarksLock } from "../hooks/useMarksLock";
import QuizResultsView from "../components/Quizzes/results/QuizResultsView";
import { buildRows, buildStats } from "../components/Quizzes/results/model";
import UserAvatar from "../components/ui/UserAvatar";
import React, { useState, useEffect, useMemo } from "react";
import { useParams, useNavigate } from "react-router-dom";
import axios from "../utils/axiosConfig";
import { CheckCircle, Search, User, AlertTriangle, ClipboardList, X } from "lucide-react";
import { toast } from "react-toastify";
import GradeAdjustmentModal from "../components/Quizzes/GradeAdjustmentModal";
import { usePermissions } from "../hooks/usePermissions";
import LinkedProjectsPanel from "../components/Projects/LinkedProjectsPanel";
import PracticalGradingBanner from "../components/Quizzes/PracticalGradingBanner";
import { QuizApiService } from "../services/quizApi";
import type { QuizQuestion } from "../types/quiz.types";

interface QuizSubmission {
  id: number;
  student_id: number;
  student_name?: string;
  student_email?: string;
  completed_at: string | null;
  time_taken: number;
  total_score: number | string;
  max_score: number | string;
  percentage: number | string;
  grade?: string;
  status: "completed" | "in_progress" | "expired";
  grade_status: "graded" | "pending" | "auto_graded";
  attempt_number: number;
  submission_id: number;
}

interface Quiz {
  id: number;
  title: string;
  description: string;
  total_points: number;
  time_limit?: number;
  max_attempts?: number;
  created_by?: number;
  /** creator or super admin (GET /quizzes/:id) */
  can_manage?: boolean;
  /** any teacher of the quiz's subject, the creator or a super admin */
  can_grade?: boolean;
}

const QuizSubmissionsPage: React.FC = () => {
  const { quizId } = useParams<{ quizId: string }>();
  const navigate = useNavigate();
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const { can, canManageOwned } = usePermissions();
  // Any teacher of the quiz's subject grades and records manual marks;
  // deleting / resetting submissions stays with the quiz's creator or a
  // super admin (both enforced server-side too).
  const canManage =
    !!quiz &&
    (quiz.can_manage ?? canManageOwned(quiz.created_by, "QUIZZES_MANAGE_ANY"));
  const canGrade = !!quiz && (quiz.can_grade ?? canManage);
  const { lock, localLocked } = useMarksLock("quiz", Number(quizId));
  const [submissions, setSubmissions] = useState<QuizSubmission[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<{
    type: "single" | "all";
    submissionId?: number;
    studentName?: string;
  } | null>(null);
  const [resettingAll, setResettingAll] = useState(false);
  const [adjustingSubmissionId, setAdjustingSubmissionId] = useState<
    number | null
  >(null);
  const [showManualModal, setShowManualModal] = useState(false);
  const [manualStep, setManualStep] = useState<1 | 2 | 3>(1);
  const [manualStudent, setManualStudent] = useState<{
    id: number;
    name: string;
    email: string;
  } | null>(null);
  const [manualStudentSearch, setManualStudentSearch] = useState("");
  const [enrolledStudents, setEnrolledStudents] = useState<
    { id: number; name: string; email: string }[]
  >([]);
  const [manualQuestions, setManualQuestions] = useState<QuizQuestion[]>([]);
  const [manualMarks, setManualMarks] = useState<Record<number, number>>({});
  const [loadingManualData, setLoadingManualData] = useState(false);
  const [initializingManual, setInitializingManual] = useState(false);

  // The class of the quiz (students who get a report card this term), to show who has no mark yet.
  const [roster, setRoster] = useState<{ id: number; name: string; email: string }[] | null>(null);
  const [rosterLoading, setRosterLoading] = useState(true);
  const fetchRoster = async () => {
    if (!quizId) return;
    setRosterLoading(true);
    try {
      setRoster((await QuizApiService.getQuizStudents(Number(quizId))).data ?? []);
    } catch {
      setRoster(null);
    } finally {
      setRosterLoading(false);
    }
  };

  useEffect(() => {
    if (quizId) {
      fetchQuiz();
      fetchSubmissions();
      fetchRoster();
    }
  }, [quizId]);

  const fetchQuiz = async () => {
    try {
      const response = await axios.get(`/quizzes/${quizId}`);
      setQuiz(response.data.data);
    } catch (error) {
      console.error("Error fetching quiz:", error);
    }
  };

  const handleDeleteSubmission = async (submissionId: number) => {
    setDeletingId(submissionId);
    try {
      await axios.delete(`/quizzes/submissions/${submissionId}/delete`);
      toast.success("Submission deleted successfully");
      setSubmissions((prev) =>
        prev.filter((s) => s.submission_id !== submissionId),
      );
    } catch (err: any) {
      toast.error(
        err?.response?.data?.message || "Failed to delete submission",
      );
    } finally {
      setDeletingId(null);
      setConfirmDelete(null);
    }
  };

  const handleDeleteAllSubmissions = async () => {
    if (!quizId) return;
    setResettingAll(true);
    try {
      await axios.delete(`/quizzes/${quizId}/submissions/all`);
      toast.success("All submissions and proctoring data deleted");
      setSubmissions([]);
    } catch (err: any) {
      toast.error(
        err?.response?.data?.message || "Failed to delete submissions",
      );
    } finally {
      setResettingAll(false);
      setConfirmDelete(null);
    }
  };

  const fetchSubmissions = async (silent = false) => {
    if (!quizId) return;

    try {
      if (!silent) setLoading(true);
      const response = await axios.get(`/quizzes/${quizId}/submissions`);
      setSubmissions(response.data.data || []);
    } catch (error: any) {
      console.error("Error fetching submissions:", error);
      if (!silent)
        setError(error.response?.data?.message || "Failed to load submissions");
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const resetManualModal = () => {
    setShowManualModal(false);
    setManualStep(1);
    setManualStudent(null);
    setManualStudentSearch("");
    setEnrolledStudents([]);
    setManualQuestions([]);
    setManualMarks({});
  };

  const handleOpenManualModal = async (preselect?: { id: number; name: string; email: string }) => {
    setShowManualModal(true);
    setManualStep(1);
    setManualStudent(null);
    setManualStudentSearch("");
    setManualMarks({});
    if (!quizId) return;
    setLoadingManualData(true);
    try {
      const [studentsRes, questionsRes] = await Promise.all([
        QuizApiService.getQuizStudents(Number(quizId)),
        QuizApiService.getQuizQuestions(Number(quizId)),
      ]);
      const gradedIds = new Set(
        submissions
          .filter(
            (s) =>
              s.status === "completed" ||
              s.grade_status === "graded" ||
              s.grade_status === "auto_graded",
          )
          .map((s) => s.student_id),
      );
      setEnrolledStudents(studentsRes.data.filter((s) => !gradedIds.has(s.id) && !localLocked(s.id)));
      const questions = questionsRes.data;
      setManualQuestions(questions);
      const initial: Record<number, number> = {};
      questions.forEach((q) => {
        initial[q.id] = 0;
        (q as any).points = parseFloat(String(q.points));
      });
      setManualMarks(initial);
      // Opened from the "no mark" list: that student is already picked.
      if (preselect) {
        setManualStudent(preselect);
        setManualStep(2);
      }
    } catch (err: any) {
      toast.error("Failed to load students or questions");
    } finally {
      setLoadingManualData(false);
    }
  };

  const handleManualApprove = async () => {
    if (!quizId || !manualStudent) return;
    setInitializingManual(true);
    try {
      const initRes = await QuizApiService.initializeManualSubmission(
        Number(quizId),
        manualStudent.id,
      );
      await QuizApiService.gradeSubmission(
        initRes.data.submission_id,
        manualMarks,
      );
      toast.success("Marks recorded successfully.");
      resetManualModal();
      await fetchSubmissions(true);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to record marks");
    } finally {
      setInitializingManual(false);
    }
  };

  const rows = useMemo(() => buildRows(submissions, roster), [submissions, roster]);
  const stats = useMemo(() => buildStats(rows, roster), [rows, roster]);

  return (
    <div className="">
      <QuizResultsView
        title={quiz?.title ?? null}
        loading={loading}
        error={error}
        rows={rows}
        stats={stats}
        rosterLoading={rosterLoading}
        canGrade={canGrade}
        canManage={canManage}
        lock={lock}
        viewOnly={!!quiz && !canGrade}
        deletingId={deletingId}
        resettingAll={resettingAll}
        onBack={() => navigate(-1)}
        onRetry={() => {
          setError(null);
          void fetchSubmissions();
          void fetchRoster();
        }}
        onRecord={(student) => void handleOpenManualModal(student)}
        onResetAll={() => setConfirmDelete({ type: "all" })}
        onView={(id) => navigate(`/quizzes/${quizId}/submissions/${id}`)}
        onAdjust={(id) => setAdjustingSubmissionId(id)}
        onDelete={(row) => row.submission_id != null && setConfirmDelete({ type: "single", submissionId: row.submission_id, studentName: row.name || "this student" })}
      >
        {/* TMCode practical questions: grade the submitted projects against their criteria. */}
        {quizId && canGrade && (can("PROJECTS_MONITOR") || can("PROJECTS_VIEW_ALL")) && <PracticalGradingBanner quizId={Number(quizId)} />}
        {/* TMCode projects students linked to this quiz (collapsed: most quizzes have none). */}
        {quizId && can("PROJECTS_MONITOR") && <LinkedProjectsPanel activityType="quiz" activityId={Number(quizId)} collapsible />}
      </QuizResultsView>

      {/* Grade Adjustment Modal */}
      {adjustingSubmissionId !== null && (
        <GradeAdjustmentModal
          submissionId={adjustingSubmissionId}
          onClose={() => setAdjustingSubmissionId(null)}
          onSaved={fetchSubmissions}
        />
      )}

      {/* Record Manual Marks Modal — 3-step wizard */}
      {showManualModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
          <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-2xl shadow-2xl w-full max-w-4xl mx-4 flex flex-col max-h-[90vh]">
            {/* Header */}
            <div className="flex items-center justify-between px-6 pt-6 pb-4 border-b border-gray-100 dark:border-gray-800 flex-shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 bg-blue-100 dark:bg-blue-900/30 rounded-full flex items-center justify-center flex-shrink-0">
                  <ClipboardList className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-text-primary-light dark:text-text-primary-dark">
                    Record Manual Marks
                  </h3>
                  <p className="text-xs text-text-secondary-light dark:text-text-secondary-dark/70">
                    Step {manualStep} of 3 —{" "}
                    {manualStep === 1
                      ? "Select student"
                      : manualStep === 2
                        ? "Enter marks"
                        : "Preview & approve"}
                  </p>
                </div>
              </div>
              <button
                onClick={resetManualModal}
                className="p-1 rounded-full hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
              >
                <X className="w-4 h-4 text-gray-500" />
              </button>
            </div>

            {/* Step indicators */}
            <div className="flex items-center gap-2 px-6 py-3 flex-shrink-0">
              {([1, 2, 3] as const).map((s) => (
                <React.Fragment key={s}>
                  <div
                    className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0 ${manualStep >= s ? "bg-blue-600 text-white" : "bg-gray-100 dark:bg-gray-800 text-gray-400"}`}
                  >
                    {s}
                  </div>
                  {s < 3 && (
                    <div
                      className={`flex-1 h-0.5 ${manualStep > s ? "bg-blue-600" : "bg-gray-100 dark:bg-gray-800"}`}
                    />
                  )}
                </React.Fragment>
              ))}
            </div>

            {/* Step content */}
            <div className="flex-1 overflow-y-auto px-6 py-2">
              {/* Step 1: Select student */}
              {manualStep === 1 && (
                <div>
                  <div className="relative mb-3">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3 h-3 text-gray-400" />
                    <input
                      type="text"
                      placeholder="Search students..."
                      value={manualStudentSearch}
                      onChange={(e) => setManualStudentSearch(e.target.value)}
                      className="w-full pl-8 pr-3 py-2 text-sm border border-gray-200 dark:border-gray-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white dark:bg-gray-800 text-text-primary-light dark:text-text-primary-dark"
                    />
                  </div>
                  {loadingManualData ? (
                    <div className="py-8 text-center text-sm text-gray-500">
                      Loading students...
                    </div>
                  ) : enrolledStudents.length === 0 ? (
                    <div className="py-8 text-center text-sm text-gray-500">
                      All enrolled students have already been graded.
                    </div>
                  ) : (
                    <div className="space-y-1">
                      {enrolledStudents
                        .filter(
                          (s) =>
                            !manualStudentSearch ||
                            s.name
                              .toLowerCase()
                              .includes(manualStudentSearch.toLowerCase()) ||
                            s.email
                              .toLowerCase()
                              .includes(manualStudentSearch.toLowerCase()),
                        )
                        .map((s) => (
                          <button
                            key={s.id}
                            onClick={() => setManualStudent(s)}
                            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-colors ${manualStudent?.id === s.id ? "bg-blue-50 dark:bg-blue-900/30 border border-blue-300 dark:border-blue-700" : "hover:bg-gray-50 dark:hover:bg-gray-800 border border-transparent"}`}
                          >
                            <UserAvatar decorative userId={s.id} name={s.name} size={32} shape="rounded" />
                            <div className="min-w-0">
                              <div className="text-sm font-medium text-text-primary-light dark:text-text-primary-dark truncate">
                                {s.name}
                              </div>
                              <div className="text-xs text-text-secondary-light dark:text-text-secondary-dark/70 truncate">
                                {s.email}
                              </div>
                            </div>
                            {manualStudent?.id === s.id && (
                              <CheckCircle className="w-4 h-4 text-blue-600 ml-auto flex-shrink-0" />
                            )}
                          </button>
                        ))}
                    </div>
                  )}
                </div>
              )}

              {/* Step 2: Enter marks */}
              {manualStep === 2 && (
                <div>
                  <div className="mb-3 p-3 bg-blue-50 dark:bg-blue-900/20 rounded-xl flex items-center gap-2">
                    <User className="w-4 h-4 text-blue-600 flex-shrink-0" />
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-text-primary-light dark:text-text-primary-dark truncate">
                        {manualStudent?.name}
                      </div>
                      <div className="text-xs text-gray-500 truncate">
                        {manualStudent?.email}
                      </div>
                    </div>
                  </div>
                  {manualQuestions.length === 0 ? (
                    <div className="py-8 text-center text-sm text-gray-500">
                      No questions found for this quiz.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {manualQuestions.map((q, idx) => {
                        const text =
                          q.questionBank?.question_text ||
                          q.question_text ||
                          `Question ${idx + 1}`;
                        const max = parseFloat(String(q.points));
                        const current = manualMarks[q.id] ?? 0;
                        return (
                          <div
                            key={q.id}
                            className="flex items-start gap-3 p-3 border border-gray-100 dark:border-gray-800 rounded-xl"
                          >
                            <div className="w-6 h-6 bg-blue-100 dark:bg-blue-900/30 rounded-lg flex items-center justify-center flex-shrink-0 text-xs font-bold text-blue-700 dark:text-blue-300 mt-0.5">
                              {idx + 1}
                            </div>
                            <div className="flex-1 min-w-0">
                              <p className="text-sm text-text-primary-light dark:text-text-primary-dark line-clamp-2">
                                {text}
                              </p>
                              <p className="text-xs text-gray-400 mt-0.5">
                                Max: {max} pts
                              </p>
                            </div>
                            <input
                              type="number"
                              min={0}
                              max={max}
                              step={0.5}
                              value={current}
                              onChange={(e) => {
                                const v = Math.min(
                                  max,
                                  Math.max(0, parseFloat(e.target.value) || 0),
                                );
                                setManualMarks((prev) => ({
                                  ...prev,
                                  [q.id]: v,
                                }));
                              }}
                              className="w-20 px-2 py-1.5 text-sm text-center border border-gray-200 dark:border-gray-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white dark:bg-gray-800 text-text-primary-light dark:text-text-primary-dark flex-shrink-0"
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}
                  <div className="mt-3 p-3 bg-gray-50 dark:bg-gray-800/50 rounded-xl flex items-center justify-between">
                    <span className="text-sm font-medium text-text-secondary-light dark:text-text-secondary-dark">
                      Total
                    </span>
                    <span className="text-sm font-bold text-blue-700 dark:text-blue-300">
                      {Object.values(manualMarks).reduce((a, b) => a + b, 0)} /{" "}
                      {manualQuestions.reduce(
                        (a, q) => a + parseFloat(String(q.points)),
                        0,
                      )}{" "}
                      pts
                    </span>
                  </div>
                </div>
              )}

              {/* Step 3: Preview */}
              {manualStep === 3 && (
                <div>
                  <div className="mb-3 p-3 bg-blue-50 dark:bg-blue-900/20 rounded-xl flex items-center gap-2">
                    <User className="w-4 h-4 text-blue-600 flex-shrink-0" />
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-text-primary-light dark:text-text-primary-dark truncate">
                        {manualStudent?.name}
                      </div>
                      <div className="text-xs text-gray-500 truncate">
                        {manualStudent?.email}
                      </div>
                    </div>
                  </div>
                  <div className="border border-gray-100 dark:border-gray-800 rounded-xl overflow-hidden">
                    <table className="w-full text-sm">
                      <thead className="bg-gray-50 dark:bg-gray-800/50">
                        <tr>
                          <th className="px-3 py-2 text-left text-xs font-semibold text-gray-500">
                            #
                          </th>
                          <th className="px-3 py-2 text-left text-xs font-semibold text-gray-500">
                            Question
                          </th>
                          <th className="px-3 py-2 text-right text-xs font-semibold text-gray-500">
                            Max
                          </th>
                          <th className="px-3 py-2 text-right text-xs font-semibold text-gray-500">
                            Awarded
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {manualQuestions.map((q, idx) => {
                          const text =
                            q.questionBank?.question_text ||
                            q.question_text ||
                            `Question ${idx + 1}`;
                          return (
                            <tr
                              key={q.id}
                              className="border-t border-gray-100 dark:border-gray-800"
                            >
                              <td className="px-3 py-2 text-xs text-gray-400">
                                {idx + 1}
                              </td>
                              <td className="px-3 py-2 text-xs text-text-secondary-light dark:text-text-secondary-dark max-w-[180px] truncate">
                                {text}
                              </td>
                              <td className="px-3 py-2 text-xs text-gray-500 text-right">
                                {parseFloat(String(q.points))}
                              </td>
                              <td className="px-3 py-2 text-xs font-semibold text-blue-700 dark:text-blue-300 text-right">
                                {manualMarks[q.id] ?? 0}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  {(() => {
                    const total = Object.values(manualMarks).reduce(
                      (a, b) => a + b,
                      0,
                    );
                    const max = manualQuestions.reduce(
                      (a, q) => a + parseFloat(String(q.points)),
                      0,
                    );
                    const pct = max > 0 ? Math.round((total / max) * 100) : 0;
                    return (
                      <div className="mt-3 p-3 bg-blue-50 dark:bg-blue-900/20 rounded-xl flex items-center justify-between">
                        <span className="text-sm font-medium text-text-secondary-light dark:text-text-secondary-dark">
                          Final Score
                        </span>
                        <span className="text-sm font-bold text-blue-700 dark:text-blue-300">
                          {total} / {max} pts ({pct}%)
                        </span>
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>

            {/* Footer buttons */}
            <div className="flex gap-3 px-6 py-4 border-t border-gray-100 dark:border-gray-800 flex-shrink-0">
              <button
                onClick={
                  manualStep === 1
                    ? resetManualModal
                    : () => setManualStep((s) => (s - 1) as 1 | 2 | 3)
                }
                className="flex-1 px-6 py-3 text-sm font-medium border border-gray-200 dark:border-gray-700 rounded-full hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
              >
                {manualStep === 1 ? "Cancel" : "Back"}
              </button>
              {manualStep < 3 ? (
                <button
                  onClick={() => setManualStep((s) => (s + 1) as 2 | 3)}
                  disabled={
                    manualStep === 1
                      ? !manualStudent
                      : manualQuestions.length === 0
                  }
                  className="flex-1 px-6 py-3 text-sm font-medium bg-blue-600 hover:bg-blue-700 text-white rounded-full transition-colors disabled:opacity-50"
                >
                  Next
                </button>
              ) : (
                <button
                  onClick={handleManualApprove}
                  disabled={initializingManual}
                  className="flex-1 px-6 py-3 text-sm font-medium bg-blue-600 hover:bg-blue-700 text-white rounded-full transition-colors disabled:opacity-50"
                >
                  {initializingManual ? "Saving..." : "Approve & Save"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
          <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-2xl p-6 max-w-sm w-full mx-4 shadow-2xl">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 bg-red-100 dark:bg-red-900/30 rounded-full flex items-center justify-center flex-shrink-0">
                <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-text-primary-light dark:text-text-primary-dark">
                  {confirmDelete.type === "all"
                    ? "Reset All Submissions"
                    : "Delete Submission"}
                </h3>
                <p className="text-xs text-text-secondary-light dark:text-text-secondary-dark/70">
                  This action cannot be undone
                </p>
              </div>
            </div>
            <p className="text-sm text-text-secondary-light dark:text-text-secondary-dark mb-6">
              {confirmDelete.type === "all"
                ? `This will permanently delete all ${submissions.length} submission(s) and all proctoring data for this quiz.`
                : `This will permanently delete ${confirmDelete.studentName}'s submission and their proctoring data.`}
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => setConfirmDelete(null)}
                className="flex-1 px-6 py-3 text-sm font-medium border border-gray-200 dark:border-gray-700 rounded-full hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  if (confirmDelete.type === "all") {
                    handleDeleteAllSubmissions();
                  } else if (confirmDelete.submissionId != null) {
                    handleDeleteSubmission(confirmDelete.submissionId);
                  }
                }}
                disabled={resettingAll || deletingId != null}
                className="flex-1 px-6 py-3 text-sm font-medium bg-red-600 hover:bg-red-700 text-white rounded-full transition-colors disabled:opacity-50"
              >
                {resettingAll || deletingId != null ? "Deleting..." : "Delete"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default QuizSubmissionsPage;
