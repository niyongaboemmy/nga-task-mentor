import MissingMarksPanel, { type MissingMarkItem } from "../Common/MissingMarksPanel";
import React from "react";
import { motion, AnimatePresence } from "framer-motion";
import SubmissionSummaryItem, {
  type SubmissionItemInterface,
} from "./SubmissionSummaryItem";

interface SubmissionListProps {
  submissions: SubmissionItemInterface[];
  assignment: {
    id: string;
    title: string;
    due_date: string;
    max_score: string;
    submission_type: string;
    status?: "draft" | "published" | "completed";
  };
  canSubmit: boolean;
  canManageAssignment: boolean;
  isOverdue: boolean;
  isStudent: boolean;
  userSubmission: () => SubmissionItemInterface | undefined;
  formatDate: (dateString: string) => string;
  getSubmissionStatusColor: (status: string) => string;
  onViewDetails: (submission: SubmissionItemInterface) => void;
  onOpenSubmissionModal: () => void;
}

const SubmissionList: React.FC<SubmissionListProps> = ({
  submissions,
  assignment,
  canSubmit,
  canManageAssignment,
  isOverdue,
  isStudent,
  userSubmission,
  formatDate,
  getSubmissionStatusColor,
  onViewDetails,
  onOpenSubmissionModal,
}) => {
  // Calculate submission statistics
  const gradedCount = submissions.filter((s) => s.status === "graded").length;
  const submittedCount = submissions.filter(
    (s) => s.status === "submitted",
  ).length;
  // Count pending submissions: both actual pending submissions and placeholder non-submitters
  const pendingCount = submissions.filter((s) => s.status === "pending").length;
  // No mark yet: nothing handed in, or handed in and not graded.
  const hasMark = (s: SubmissionItemInterface) => s.grade !== null && s.grade !== undefined && String(s.grade) !== "";
  const keyOf = (s: SubmissionItemInterface, i: number) => String(s.id ?? `p-${s.student?.id ?? i}`);
  const unmarked = submissions.map((s, i) => ({ s, key: keyOf(s, i) })).filter(({ s }) => !hasMark(s));
  const missingMarks: MissingMarkItem[] = unmarked.map(({ s, key }) => ({
    key,
    name: `${s.student?.first_name ?? ""} ${s.student?.last_name ?? ""}`.trim() || s.student?.email || "Student",
    detail: s.student?.email ?? null,
    reason: (s as { _isPlaceholder?: boolean })._isPlaceholder || !s.submitted_at ? "No work handed in" : "Handed in, not graded",
  }));

  return (
    <div className="space-y-4">
      {/* Submission Statistics Dashboard - Only for Instructors */}
      {canManageAssignment && submissions.length > 0 && (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="grid grid-cols-1 sm:grid-cols-3 gap-4"
        >
          <div className="bg-green-50 dark:bg-green-900/20 rounded-2xl p-4 border border-green-200 dark:border-green-700">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 bg-green-100 dark:bg-green-800 rounded-2xl flex items-center justify-center">
                <svg
                  className="w-5 h-5 text-green-600 dark:text-green-400"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
                  />
                </svg>
              </div>
              <div>
                <p className="text-sm font-medium text-green-700 dark:text-green-400">
                  Graded
                </p>
                <p className="text-2xl font-semibold text-green-900 dark:text-green-100">
                  {gradedCount}
                </p>
              </div>
            </div>
          </div>

          <div className="bg-blue-50 dark:bg-blue-900/20 rounded-2xl p-4 border border-blue-200 dark:border-blue-700">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 bg-blue-100 dark:bg-blue-800 rounded-2xl flex items-center justify-center">
                <svg
                  className="w-5 h-5 text-blue-600 dark:text-blue-400"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8"
                  />
                </svg>
              </div>
              <div>
                <p className="text-sm font-medium text-blue-700 dark:text-blue-400">
                  Submitted
                </p>
                <p className="text-2xl font-semibold text-blue-900 dark:text-blue-100">
                  {submittedCount}
                </p>
              </div>
            </div>
          </div>

          <div className="bg-gray-50 dark:bg-gray-800 rounded-2xl p-4 border border-gray-200 dark:border-gray-600">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 bg-gray-200 dark:bg-gray-700 rounded-2xl flex items-center justify-center">
                <svg
                  className="w-5 h-5 text-text-secondary-light dark:text-text-secondary-dark"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                  />
                </svg>
              </div>
              <div>
                <p className="text-sm font-medium text-gray-700 dark:text-gray-400">
                  Pending
                </p>
                <p className="text-2xl font-semibold text-text-primary-light dark:text-text-primary-dark">
                  {pendingCount}
                </p>
              </div>
            </div>
          </div>
        </motion.div>
      )}

      {/* Student-specific messages */}
      {isStudent && (
        <AnimatePresence mode="popLayout">
          {/* User's own submission status */}
          {userSubmission() && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-green-50 dark:bg-green-900/20 rounded-2xl p-6 border border-green-200 dark:border-green-700"
            >
              <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                <div className="flex items-center gap-4 flex-1">
                  <div className="h-12 w-12 bg-green-100 dark:bg-green-800 rounded-2xl flex items-center justify-center">
                    <svg
                      className="w-7 h-7 text-green-600 dark:text-green-400"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
                      />
                    </svg>
                  </div>
                  <div className="flex-1">
                    <h3 className="text-lg font-semibold text-green-900 dark:text-green-100">
                      Your Assignment Submitted
                    </h3>
                    <p className="text-sm text-green-700 dark:text-green-300">
                      Submitted: {formatDate(userSubmission()!.submitted_at)}
                    </p>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
                  {userSubmission()!.grade && (
                    <div className="flex items-center gap-2 px-4 py-2 bg-white dark:bg-gray-800 rounded-2xl border border-green-300 dark:border-green-600">
                      <svg
                        className="w-4 h-4 text-green-600 dark:text-green-400"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
                        />
                      </svg>
                      <span className="text-sm font-medium text-green-800 dark:text-green-200">
                        Grade: {userSubmission()!.grade} points
                      </span>
                    </div>
                  )}

                  {/* Actions for Students */}
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => onViewDetails(userSubmission()!)}
                      className="inline-flex items-center px-4 py-2 text-sm font-medium text-green-700 dark:text-green-400 hover:text-green-900 dark:hover:text-green-200 hover:bg-green-100 dark:hover:bg-green-800 rounded-full transition-colors border border-green-300 dark:border-green-600 hover:border-green-400 dark:hover:border-green-500"
                    >
                      <svg
                        className="h-4 w-4 mr-2"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
                        />
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"
                        />
                      </svg>
                      <span className="hidden sm:inline">View Details</span>
                      <span className="sm:hidden">Details</span>
                    </button>

                    {!isOverdue &&
                      assignment.status !== "completed" &&
                      userSubmission()?.status !== "graded" &&
                      userSubmission()?.status !== "completed" &&
                      userSubmission()?.grade === null && (
                        <button
                          onClick={onOpenSubmissionModal}
                          className="inline-flex items-center px-4 py-2 text-sm font-medium text-blue-700 dark:text-blue-400 hover:text-blue-900 dark:hover:text-blue-200 hover:bg-blue-100 dark:hover:bg-blue-800 rounded-full transition-colors border border-blue-300 dark:border-blue-600 hover:border-blue-400 dark:hover:border-blue-500"
                        >
                          <svg
                            className="h-4 w-4 mr-2"
                            fill="none"
                            stroke="currentColor"
                            viewBox="0 0 24 24"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth={2}
                              d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
                            />
                          </svg>
                          <span>Edit</span>
                        </button>
                      )}
                  </div>
                </div>
              </div>
            </motion.div>
          )}

          {/* Overdue notice — late submission only allowed when assignment is published */}
          {!userSubmission() && isOverdue && assignment.status === "published" && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-orange-50 dark:bg-orange-900/20 rounded-2xl p-6 border border-orange-200 dark:border-orange-700"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  <div className="h-12 w-12 bg-orange-100 dark:bg-orange-800 rounded-2xl flex items-center justify-center">
                    <svg
                      className="w-7 h-7 text-orange-600 dark:text-orange-400"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                      />
                    </svg>
                  </div>
                  <div>
                    <h3 className="text-lg font-semibold text-orange-900 dark:text-orange-100">
                      Assignment Overdue
                    </h3>
                    <p className="text-sm text-orange-700 dark:text-orange-300">
                      Due date: {formatDate(assignment.due_date)} • Late submission allowed
                    </p>
                  </div>
                </div>
                <button
                  onClick={onOpenSubmissionModal}
                  className="inline-flex items-center px-5 py-2.5 bg-orange-600 hover:bg-orange-700 text-white text-sm font-medium rounded-full transition-colors flex-shrink-0"
                >
                  <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6v6m0 0v6m0-6h6m-6 0H6" />
                  </svg>
                  Submit Late
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      )}

      {/* Who has no mark on this assignment yet (staff). */}
      {canManageAssignment && submissions.length > 0 && (
        <MissingMarksPanel
          items={missingMarks}
          total={submissions.length}
          actionLabel="Grade"
          onAction={(item) => {
            const found = unmarked.find((u) => u.key === item.key);
            if (found) onViewDetails(found.s);
          }}
        />
      )}

      {/* Closed assignment notice for students who haven't submitted */}
      {isStudent && !userSubmission() && assignment.status === "completed" && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-gray-50 dark:bg-gray-800/40 rounded-2xl p-6 border border-gray-200 dark:border-gray-700"
        >
          <div className="flex items-center gap-4">
            <div className="h-12 w-12 bg-gray-200 dark:bg-gray-700 rounded-2xl flex items-center justify-center flex-shrink-0">
              <svg
                className="w-6 h-6 text-text-secondary-light dark:text-text-secondary-dark/70"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"
                />
              </svg>
            </div>
            <div>
              <h3 className="text-base font-semibold text-text-primary-light dark:text-text-primary-dark">
                Assignment Closed
              </h3>
              <p className="text-sm text-text-secondary-light dark:text-text-secondary-dark mt-0.5">
                This assignment has been completed and is no longer accepting submissions.
              </p>
            </div>
          </div>
        </motion.div>
      )}

      {/* First submission CTA for students (on time only — overdue students see the late banner above) */}
      {canSubmit && !isOverdue && submissions.length === 0 && (
        <div className="bg-blue-50 dark:bg-blue-900/20 rounded-2xl p-8 border border-blue-200 dark:border-blue-700">
          <div className="flex flex-col items-center gap-6 text-center">
            <div className="w-20 h-20 bg-blue-100 dark:bg-blue-800 rounded-2xl flex items-center justify-center">
              <svg
                className="w-10 h-10 text-blue-600 dark:text-blue-400"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 6v6m0 0v6m0-6h6m-6 0H6"
                />
              </svg>
            </div>
            <div className="max-w-md">
              <h3 className="text-xl font-semibold text-text-primary-light dark:text-text-primary-dark mb-2">
                Ready to Submit?
              </h3>
              <p className="text-text-secondary-light dark:text-text-secondary-dark mb-6">
                Be the first to submit your assignment and set the standard for
                your classmates!
              </p>
              <button
                onClick={onOpenSubmissionModal}
                className="inline-flex items-center px-6 py-3 bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 text-white font-medium rounded-full transition-colors"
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
                    d="M12 6v6m0 0v6m0-6h6m-6 0H6"
                  />
                </svg>
                Submit Assignment
              </button>
            </div>
          </div>
        </div>
      )}

      {/* All Submissions Grid - Only for Instructors */}
      {canManageAssignment && submissions.length > 0 ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-semibold text-text-primary-light dark:text-text-primary-dark">
              All Submissions ({submissions.length})
            </h3>
            <div className="flex items-center gap-2 text-sm text-text-secondary-light dark:text-text-secondary-dark">
              <svg
                className="w-4 h-4"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M7 16V4m0 0L3 8m4-4l4 4m6 0v12m0 0l4-4m-4 4l-4-4"
                />
              </svg>
              <span>Click any submission for details</span>
            </div>
          </div>

          <motion.div layout className="space-y-3">
            <AnimatePresence mode="popLayout">
              {submissions.map((submission, index) => (
                <motion.div
                  key={submission.id}
                  layout
                  initial={{ opacity: 0, x: -20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  transition={{ delay: index * 0.05 }}
                >
                  <SubmissionSummaryItem
                    submission={submission}
                    assignment={{
                      max_score: parseFloat(assignment.max_score),
                      status: assignment.status,
                    }}
                    formatDate={formatDate}
                    getSubmissionStatusColor={getSubmissionStatusColor}
                    onViewDetails={() => onViewDetails(submission)}
                  />
                </motion.div>
              ))}
            </AnimatePresence>
          </motion.div>
        </div>
      ) : null}

      {/* Empty state for instructors/non-students when no submissions */}
      {!canSubmit && submissions.length === 0 && (
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="bg-gray-50 dark:bg-gray-800/40 rounded-2xl p-12 border border-gray-200 dark:border-gray-800"
        >
          <div className="flex flex-col items-center gap-6 text-center max-w-md mx-auto">
            <div className="w-20 h-20 bg-gray-200 dark:bg-gray-700 rounded-2xl flex items-center justify-center">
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
                No Submissions Yet
              </h3>
              <p className="text-text-secondary-light dark:text-text-secondary-dark mb-6">
                Student submissions will appear here once they submit their
                assignments.
              </p>
            </div>
          </div>
        </motion.div>
      )}
    </div>
  );
};

export default SubmissionList;
