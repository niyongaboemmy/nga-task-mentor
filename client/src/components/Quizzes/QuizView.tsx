import { MarksLockBanner } from "../ui/MarksLock";
import { useMarksLock } from "../../hooks/useMarksLock";
import React, { useState, useEffect } from "react";
import { AiModeBadge } from "../ai/AiControls";
import { LearningOutcomesPanel } from "../competency/LearningOutcomesPanel";
import { useNavigate } from "react-router-dom";
import { useSelector, useDispatch } from "react-redux";
import { toast } from "react-toastify";
import axios from "../../utils/axiosConfig";
import {
  Eye,
  Edit3,
  Trash2,
  Plus,
  Clock,
  Users,
  ScanLine,
  BookOpen,
  CheckCircle,
  GripVertical,
  Shield,
  Settings,
  BarChart3,
  Play,
  ArrowLeft,
  Library,
  AlertTriangle,
  RefreshCw,
} from "lucide-react";
import type { RootState, AppDispatch } from "../../store";
import {
  fetchQuiz,
  fetchQuizQuestions,
  updateQuiz,
  clearCurrentQuiz,
  deleteQuestion,
  reorderQuestions,
} from "../../store/slices/quizSlice";
import type { QuizStatus, QuizQuestion } from "../../types/quiz.types";
import QuestionPreviewModal from "./QuestionPreviewModal";
import QuestionBankSelectorModal from "./QuestionBankSelectorModal";
import QuestionBankModal from "../QuestionBank/QuestionBankModal";
import type { QuestionBankEntry } from "../../types/quiz.types";
import RichTextDisplay from "../Common/RichTextDisplay";
import { usePermissions } from "../../hooks/usePermissions";
import Select from "../ui/Select";

interface QuizViewProps {
  quizId: number;
}

// Fragment Components
const QuizHeader: React.FC<{
  quiz: any;
  questions: QuizQuestion[];
  editing: boolean;
  onEdit: () => void;
  onNavigate: (path: string) => void;
  onResetAllSubmissions?: () => void;
  /** Creator or super admin: settings, status, questions, resets. */
  canManage: boolean;
  /** Its marks are on report cards: read-only for the creator too. */
  locked: boolean;
}> = ({ quiz, questions, editing, onEdit, onNavigate, onResetAllSubmissions, canManage, locked }) => {
  const navigate = useNavigate();
  const getStatusColor = (status: string) => {
    switch (status) {
      case "published":
        return "bg-emerald-100 dark:bg-gray-800 dark:text-white text-emerald-700 border-emerald-200 dark:border-emerald-200/30";
      case "draft":
        return "bg-amber-100 dark:bg-gray-800 dark:text-white text-amber-700 border-amber-200 dark:border-amber-200/30";
      case "completed":
        return "bg-blue-100 dark:bg-gray-800 dark:text-white text-blue-700 border-blue-200 dark:border-blue-200/30";
      default:
        return "bg-gray-100 dark:bg-gray-800 dark:text-white text-gray-700 border-gray-200 dark:border-gray-200/20";
    }
  };

  const getTypeColor = (type: string) => {
    switch (type) {
      case "Exam":
        return "bg-red-100 dark:bg-gray-800 dark:text-white text-red-700 border-red-200 dark:border-red-200/30";
      case "Assessment":
        return "bg-indigo-100 dark:bg-gray-800 dark:text-white text-indigo-700 border-indigo-200 dark:border-indigo-200/30";
      case "Homework":
        return "bg-orange-100 dark:bg-gray-800 dark:text-white text-orange-700 border-orange-200 dark:border-orange-200/30";
      case "Quiz":
        return "bg-green-100 dark:bg-gray-800 dark:text-white text-green-700 border-green-200 dark:border-green-200/30";
      default:
        return "bg-gray-100 text-gray-700 border-gray-200";
    }
  };

  if (editing) return null;

  return (
    <div className="bg-white/80 dark:bg-gray-900/70 backdrop-blur-xl border border-gray-200/80 dark:border-gray-800/50 rounded-2xl p-4 md:p-6 transition-all duration-300">
      <div className="flex flex-col lg:flex-row gap-4 lg:gap-6">
        {/* Left Column - Quiz Info */}
        <div className="flex-1 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="flex-1">
              <div className="flex flex-col md:flex-row gap-2 md:gap-4">
                <div>
                  <div className="flex flex-col sm:flex-row items-center gap-2 mb-3">
                    <div className="animate-fade-in">
                      <button
                        onClick={() => navigate(-1)}
                        className="inline-flex items-center gap-2 px-4 py-2 bg-white dark:bg-gray-800 hover:bg-gray-50 dark:hover:bg-gray-700 border border-gray-200 dark:border-gray-700 rounded-full transition-all duration-200 text-text-secondary-light dark:text-text-secondary-dark hover:text-gray-900 dark:hover:text-white"
                      >
                        <ArrowLeft className="w-4 h-4" />
                        <div className="truncate">Back</div>
                      </button>
                    </div>
                    <h1 className="text-xl md:text-2xl font-bold text-text-primary-light dark:text-text-primary-dark">
                      {quiz.title}
                    </h1>
                    {!canManage && !locked && (
                      <span
                        className="inline-flex items-center gap-1 rounded-full border border-gray-200 bg-gray-50 px-2.5 py-0.5 text-xs font-medium text-gray-600 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300"
                        title="Only the quiz's creator or a super admin can edit it or change its status"
                      >
                        View only
                        {quiz.quizCreator &&
                          ` · by ${quiz.quizCreator.first_name} ${quiz.quizCreator.last_name}`}
                      </span>
                    )}
                  </div>

                  <p className="text-text-secondary-light dark:text-text-secondary-dark text-sm leading-relaxed mb-3">
                    {quiz.description}
                  </p>
                  {/* Status Badges */}
                  <div className="flex flex-wrap items-center gap-2 mb-4">
                    <span
                      className={`px-3 py-1 text-xs font-semibold rounded-xl border ${getStatusColor(
                        quiz.status,
                      )} transition-all duration-200`}
                    >
                      <div className="flex items-center gap-1">
                        <div
                          className={`w-1.5 h-1.5 rounded-full ${
                            quiz.status === "published"
                              ? "bg-emerald-500"
                              : quiz.status === "draft"
                                ? "bg-amber-500"
                                : "bg-blue-500"
                          }`}
                        ></div>
                        {quiz.status.charAt(0).toUpperCase() +
                          quiz.status.slice(1)}
                      </div>
                    </span>
                    <span
                      className={`px-3 py-1 text-xs font-semibold rounded-xl border ${getTypeColor(
                        quiz.type,
                      )} transition-all duration-200`}
                    >
                      <div className="flex items-center gap-1">
                        <div
                          className={`w-1.5 h-1.5 rounded-full ${
                            quiz.type === "Exam"
                              ? "bg-red-500"
                              : quiz.type === "Assessment"
                                ? "bg-indigo-500"
                                : quiz.type === "Homework"
                                  ? "bg-orange-500"
                                  : quiz.type === "Quiz"
                                    ? "bg-green-500"
                                    : "bg-gray-500"
                          }`}
                        ></div>
                        {quiz.type.charAt(0).toUpperCase() + quiz.type.slice(1)}
                      </div>
                    </span>
                    <AiModeBadge mode={quiz.ai_mode} className="!rounded-xl !px-3 !py-1 !text-xs" />
                    {quiz.is_available && (
                      <span className="px-3 py-1 text-xs font-semibold rounded-xl border bg-emerald-100 text-emerald-700 border-emerald-200 transition-all duration-200">
                        <div className="flex items-center gap-1">
                          <Play className="w-3 h-3" />
                          Available
                        </div>
                      </span>
                    )}
                    {quiz.is_public && (
                      <span className="px-3 py-1 text-xs font-semibold rounded-xl border bg-orange-100 text-orange-700 border-orange-200 transition-all duration-200">
                        <div className="flex items-center gap-1">
                          <Eye className="w-3 h-3" />
                          Public
                        </div>
                      </span>
                    )}
                  </div>
                </div>
              </div>
              {/* Stats Cards */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="bg-blue-50 dark:bg-blue-900/20 rounded-2xl p-3 border border-blue-200 dark:border-blue-800 transition-all duration-200">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 bg-blue-500 rounded-xl flex items-center justify-center">
                      <BookOpen className="w-4 h-4 text-white" />
                    </div>
                    <div>
                      <div className="text-lg font-bold text-blue-900 dark:text-blue-100">
                        {questions.length}
                      </div>
                      <div className="text-xs text-blue-700 dark:text-blue-300">
                        Questions
                      </div>
                    </div>
                  </div>
                </div>

                <div className="bg-green-50 dark:bg-green-900/20 rounded-2xl p-3 border border-green-200 dark:border-green-800 transition-all duration-200">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 bg-green-500 rounded-xl flex items-center justify-center">
                      <CheckCircle className="w-4 h-4 text-white" />
                    </div>
                    <div>
                      <div className="text-lg font-bold text-green-900 dark:text-green-100">
                        {questions.reduce(
                          (sum, q) => sum + (Number(q.points) || 0),
                          0,
                        )}
                      </div>
                      <div className="text-xs text-green-700 dark:text-green-300">
                        Total Points
                      </div>
                    </div>
                  </div>
                </div>

                <div className="bg-amber-50 dark:bg-amber-900/20 rounded-2xl p-3 border border-amber-200 dark:border-amber-800 transition-all duration-200">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 bg-amber-500 rounded-xl flex items-center justify-center">
                      <Clock className="w-4 h-4 text-white" />
                    </div>
                    <div>
                      <div className="text-lg font-bold text-amber-900 dark:text-amber-100">
                        {(() => {
                          const totalSecs = questions.reduce(
                            (sum, q) =>
                              sum +
                              (Number(q.questionBank?.time_limit_seconds) ||
                                60),
                            0,
                          );
                          const h = Math.floor(totalSecs / 3600);
                          const m = Math.floor((totalSecs % 3600) / 60);
                          const s = totalSecs % 60;
                          return h > 0
                            ? `${h}h ${m}m ${s}s`
                            : m > 0
                              ? `${m}m ${s}s`
                              : `${s}s`;
                        })()}
                      </div>
                      <div className="text-xs text-amber-700 dark:text-amber-300">
                        Total Duration
                      </div>
                    </div>
                  </div>
                </div>

                {quiz.max_attempts && (
                  <div className="bg-orange-50 dark:bg-orange-900/20 rounded-2xl p-3 border border-orange-200 dark:border-orange-800 transition-all duration-200">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 bg-orange-500 rounded-xl flex items-center justify-center">
                        <Users className="w-4 h-4 text-white" />
                      </div>
                      <div>
                        <div className="text-lg font-bold text-orange-900 dark:text-orange-100">
                          {quiz.max_attempts}
                        </div>
                        <div className="text-xs text-orange-700 dark:text-orange-300">
                          Attempts
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Instructions */}
          {quiz.instructions && (
            <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-2xl p-4">
              <div className="flex items-center gap-2 mb-3">
                <div className="w-3 h-3 bg-blue-500 rounded-full"></div>
                <span className="text-base font-semibold text-blue-900 dark:text-blue-100">
                  Instructions
                </span>
              </div>
              <p className="text-xs text-blue-800 dark:text-blue-200 leading-relaxed">
                {quiz.instructions}
              </p>
            </div>
          )}
          {quiz.id ? <LearningOutcomesPanel taskType="quiz" taskId={quiz.id} /> : null}
        </div>

        {/* Right Column - Action Buttons */}
        <div className="lg:w-72 space-y-2">
          {/* <button
            onClick={onEdit}
            className="w-full px-4 py-3 flex items-center justify-center gap-2 text-sm font-medium border border-gray-300 text-gray-700 dark:text-white dark:border-gray-600 dark:hover:bg-gray-700 rounded-2xl hover:bg-gray-50 transition-all duration-200 hover:scale-105 transform"
          >
            <Edit3 className="w-4 h-4" />
            Edit Quiz
          </button> */}
          {canManage && (
          <button
            onClick={() => onNavigate(`/quizzes/${quiz.id}/settings`)}
            className="w-full px-4 py-3 flex items-center justify-center gap-2 text-sm font-medium border border-gray-300 text-gray-700 dark:text-white dark:border-gray-600 dark:hover:bg-gray-700 rounded-2xl hover:bg-gray-50 transition-all duration-200 hover:scale-105 transform"
          >
            <Settings className="w-4 h-4" />
            Update Quiz Settings
          </button>
          )}
          {canManage && (
          <button
            onClick={() =>
              onNavigate(`/quizzes/${quiz.id}/proctoring/settings`)
            }
            className="w-full px-4 py-3 flex items-center justify-center gap-2 text-sm font-medium border border-red-300 text-red-700 dark:text-red-300 dark:border-red-600 dark:hover:bg-red-900 rounded-2xl hover:bg-red-50 transition-all duration-200 hover:scale-105 transform"
          >
            <Shield className="w-4 h-4" />
            Proctoring Settings
          </button>
          )}
          <button
            onClick={() =>
              onNavigate(`/quizzes/${quiz.id}/proctoring/monitoring`)
            }
            className="w-full px-4 py-3 flex items-center justify-center gap-2 text-sm font-medium border border-blue-300 text-blue-700 dark:text-blue-300 dark:border-blue-600 dark:hover:bg-blue-900 rounded-2xl hover:bg-blue-50 transition-all duration-200 hover:scale-105 transform"
          >
            <Eye className="w-4 h-4" />
            Live Monitoring
          </button>
          <button
            onClick={() =>
              onNavigate(`/quizzes/${quiz.id}/proctoring/analytics`)
            }
            className="w-full px-4 py-3 flex items-center justify-center gap-2 text-sm font-medium border border-orange-300 text-orange-700 dark:text-orange-300 dark:border-orange-600 dark:hover:bg-orange-900 rounded-2xl hover:bg-orange-50 transition-all duration-200 hover:scale-105 transform"
          >
            <BarChart3 className="w-4 h-4" />
            Analytics & Reports
          </button>
          <button
            onClick={() => onNavigate(`/quizzes/${quiz.id}/submissions`)}
            className="w-full px-4 py-3 flex items-center justify-center gap-2 text-sm font-medium border border-indigo-300 text-indigo-700 dark:text-indigo-300 dark:border-indigo-600 dark:hover:bg-indigo-900 rounded-2xl hover:bg-indigo-50 transition-all duration-200 hover:scale-105 transform"
          >
            <Users className="w-4 h-4" />
            View Submissions
          </button>
          <button
            onClick={() => onNavigate(`/quizzes/${quiz.id}/paper-sheets`)}
            className="w-full px-4 py-3 flex items-center justify-center gap-2 text-sm font-medium border border-emerald-300 text-emerald-700 dark:text-emerald-300 dark:border-emerald-600 dark:hover:bg-emerald-900 rounded-2xl hover:bg-emerald-50 transition-all duration-200 hover:scale-105 transform"
          >
            <ScanLine className="w-4 h-4" />
            Paper answer sheets
          </button>
          {canManage && onResetAllSubmissions && (
            <button
              onClick={onResetAllSubmissions}
              className="w-full px-4 py-3 flex items-center justify-center gap-2 text-sm font-medium border border-red-300 text-red-700 dark:text-red-300 dark:border-red-600 dark:hover:bg-red-900/30 rounded-2xl hover:bg-red-50 transition-all duration-200 hover:scale-105 transform"
            >
              <RefreshCw className="w-4 h-4" />
              Reset All Submissions
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

const QuizEditForm: React.FC<{
  editForm: any;
  onChange: (field: string, value: any) => void;
  onSave: () => void;
  onCancel: () => void;
}> = ({ editForm, onChange, onSave, onCancel }) => (
  <div className="bg-white border border-gray-200 dark:bg-gray-900 dark:border-gray-800/50 rounded-2xl p-4 md:p-6">
    <div className="space-y-3">
      <div>
        <label className="block text-sm font-medium text-text-secondary-light dark:text-text-secondary-dark mb-1">
          Quiz Title
        </label>
        <input
          type="text"
          value={editForm.title}
          onChange={(e) => onChange("title", e.target.value)}
          className="w-full px-3 py-2 border border-gray-300 dark:border-gray-700 dark:bg-gray-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
        />
      </div>
      <div>
        <label className="block text-sm font-medium text-text-secondary-light dark:text-text-secondary-dark mb-1">
          Description
        </label>
        <textarea
          value={editForm.description}
          onChange={(e) => onChange("description", e.target.value)}
          rows={2}
          className="w-full px-3 py-2 border border-gray-300 dark:border-gray-700 dark:bg-gray-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent resize-none"
        />
      </div>
      <div>
        <label className="block text-sm font-medium text-text-secondary-light dark:text-text-secondary-dark mb-1">
          Instructions
        </label>
        <textarea
          value={editForm.instructions}
          onChange={(e) => onChange("instructions", e.target.value)}
          rows={2}
          className="w-full px-3 py-2 border border-gray-300 dark:border-gray-700 dark:bg-gray-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent resize-none"
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-sm font-medium text-text-secondary-light dark:text-text-secondary-dark mb-1">
            Status
          </label>
          <Select variant="outline"
            value={editForm.status}
            onChange={(e) => onChange("status", e.target.value)}
            className="w-full"
          >
            <option value="draft">Draft</option>
            <option value="published">Published</option>
            <option value="completed">Completed</option>
          </Select>
        </div>
        <div className="flex items-center pt-6">
          <input
            type="checkbox"
            id="is_public"
            checked={editForm.is_public}
            onChange={(e) => onChange("is_public", e.target.checked)}
            className="h-4 w-4 text-blue-600 focus:ring-blue-500 border-gray-300 rounded"
          />
          <label
            htmlFor="is_public"
            className="ml-2 text-sm text-text-secondary-light dark:text-text-secondary-dark"
          >
            Public access
          </label>
        </div>
      </div>
      <div className="flex justify-end gap-2 pt-2">
        <button
          onClick={onCancel}
          className="px-4 py-2 text-sm border border-gray-300 text-gray-700 dark:text-white rounded-full hover:bg-gray-50 dark:hover:bg-blue-700 dark:hover:border-blue-700 transition-colors"
        >
          Cancel
        </button>
        <button
          onClick={onSave}
          className="px-4 py-2 text-sm bg-blue-600 text-white rounded-full hover:bg-blue-700 transition-colors"
        >
          Save Changes
        </button>
      </div>
    </div>
  </div>
);

const QuestionCard: React.FC<{
  question: QuizQuestion;
  index: number;
  onPreview: () => void;
  onEdit: () => void;
  onDelete: () => void;
  isDeleting: boolean;
  isDragging?: boolean;
  isDragOver?: boolean;
  onDragStart?: () => void;
  onDragOver?: (e: React.DragEvent) => void;
  onDragLeave?: () => void;
  onDrop?: (e: React.DragEvent) => void;
  editing?: boolean;
  isReordering?: boolean;
  /** Hide edit/delete/reorder for viewers who don't own the quiz. */
  readOnly?: boolean;
}> = ({
  question,
  index,
  onPreview,
  onEdit,
  onDelete,
  isDeleting,
  isDragging = false,
  isDragOver = false,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
  editing: editingProp = false,
  isReordering = false,
  readOnly = false,
}) => {
  // Read-only viewers get the same locked-down card as edit mode (no drag).
  const editing = editingProp || readOnly;
  const getTypeIcon = (type: string) => {
    switch (type) {
      case "single_choice":
        return "🔘";
      case "multiple_choice":
        return "☑️";
      case "true_false":
        return "✅";
      case "numerical":
        return "🔢";
      case "matching":
        return "🔗";
      case "fill_blank":
        return "📝";
      case "short_answer":
        return "💬";
      default:
        return "❓";
    }
  };

  return (
    <div
      className={`bg-white/80 dark:bg-gray-900/70 backdrop-blur-xl border border-gray-200/80 dark:border-gray-800/50 rounded-xl md:rounded-2xl p-4 hover:border-gray-300 dark:hover:border-gray-600 transition-all duration-200 ${
        isDragging
          ? "opacity-50 scale-95 ring-2 ring-blue-400 ring-opacity-50"
          : isDragOver
            ? "border-blue-400 bg-blue-50 scale-105 ring-2 ring-blue-400 ring-opacity-50 border-dashed"
            : "hover:border-gray-300 dark:hover:border-gray-600"
      } ${!editing && !isReordering ? "cursor-move" : ""} ${
        isReordering ? "pointer-events-none opacity-75" : ""
      }`}
      draggable={!editing && !isReordering}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      role="listitem"
      aria-label={`Question ${index + 1}: ${question.questionBank?.question_text || "Unknown"}`}
    >
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div className="flex-1">
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <span className="text-xs font-medium text-gray-500 bg-gray-100 dark:bg-gray-700 px-2 py-1 rounded-xl">
              Q{index + 1}
            </span>
            <span className="text-xs text-text-secondary-light dark:text-text-secondary-dark flex items-center gap-1">
              <span className="text-base">
                {getTypeIcon(question.questionBank?.question_type || "unknown")}
              </span>
              {question.questionBank?.question_type?.replace("_", " ") ||
                "Unknown"}
            </span>
            <span className="px-2 py-1 text-xs font-medium rounded-xl bg-blue-100 text-blue-700 border border-blue-200 dark:bg-blue-900/50 dark:text-blue-300 dark:border-blue-800">
              {question.points}pt
            </span>
            <span className="px-2 py-1 text-xs font-medium rounded-xl bg-gray-100 text-gray-700 border border-gray-200 dark:bg-gray-800 dark:text-gray-300 dark:border-gray-700 flex items-center gap-1">
              <Clock className="w-3 h-3" />
              {(() => {
                const secs = question.questionBank?.time_limit_seconds || 60;
                return secs >= 60
                  ? `${Math.floor(secs / 60)}m ${secs % 60}s`
                  : `${secs}s`;
              })()}
            </span>
          </div>
          <h3 className="text-base font-medium text-text-primary-light dark:text-text-primary-dark mb-2 leading-tight">
            <RichTextDisplay
              content={question.questionBank?.question_text || ""}
            />
          </h3>
          {question.questionBank?.explanation && (
            <div className="text-xs text-text-secondary-light dark:text-text-secondary-dark bg-gray-50 dark:bg-gray-800/30 p-3 rounded-2xl border border-gray-100 dark:border-gray-600/30">
              <RichTextDisplay
                content={question.questionBank?.explanation || ""}
              />
            </div>
          )}
        </div>
        <div className="flex gap-2 sm:ml-4">
          {/* Drag Handle */}
          {!readOnly && !editing && !isReordering && (
            <div
              className="p-2 text-gray-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/50 rounded-xl transition-all duration-200 cursor-grab active:cursor-grabbing focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-opacity-50 hover:scale-110 transform"
              onMouseDown={(e) => {
                e.preventDefault();
                // This helps ensure the drag starts properly
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  // Could implement keyboard-based reordering here if needed
                }
              }}
              tabIndex={0}
              role="button"
              aria-label={`Drag question ${index + 1} to reorder`}
              title="Drag to reorder questions"
            >
              <GripVertical className="w-4 h-4" />
            </div>
          )}
          <button
            onClick={onPreview}
            className="p-2 text-gray-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/50 rounded-xl transition-all duration-200 hover:scale-110 transform"
            title="Preview question"
          >
            <Eye className="w-4 h-4" />
          </button>
          {!readOnly && (
          <>
          <button
            onClick={onEdit}
            className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700 rounded-xl transition-all duration-200 hover:scale-110 transform"
            title="Edit question"
          >
            <Edit3 className="w-4 h-4" />
          </button>
          <button
            onClick={onDelete}
            disabled={isDeleting}
            className="p-2 text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/50 rounded-xl transition-all duration-200 hover:scale-110 transform disabled:opacity-50 disabled:cursor-not-allowed"
            title="Delete question"
          >
            <Trash2 className="w-4 h-4" />
          </button>
          </>
          )}
        </div>
      </div>
    </div>
  );
};

const EmptyQuestionsState: React.FC<{
  onAddQuestion: () => void;
}> = ({ onAddQuestion }) => (
  <div className="text-center pb-12">
    <div className="w-16 h-16 mx-auto mb-4 bg-blue-100 dark:bg-blue-900/20 rounded-xl flex items-center justify-center">
      <BookOpen className="w-8 h-8 text-blue-500 dark:text-blue-400" />
    </div>
    <h3 className="text-lg font-semibold text-text-primary-light dark:text-text-primary-dark mb-2">
      No questions yet
    </h3>
    <p className="text-sm text-text-secondary-light dark:text-text-secondary-dark mb-6 max-w-md mx-auto">
      Start building your quiz with engaging questions to create an amazing
      learning experience
    </p>
    <button
      onClick={onAddQuestion}
      className="inline-flex items-center px-4 py-2.5 text-sm font-normal bg-blue-600 text-white rounded-full hover:bg-blue-700 transition-all duration-200 hover:scale-105 transform"
    >
      <Plus className="w-4 h-4 mr-2" />
      Add Your First Question
    </button>
  </div>
);

const LoadingSpinner: React.FC<{ message?: string }> = ({
  message = "Loading...",
}) => (
  <div className="flex items-center justify-center py-8">
    <div className="animate-spin rounded-full h-6 w-6 border-2 border-blue-600 border-t-transparent"></div>
    <span className="ml-2 text-sm text-gray-600">{message}</span>
  </div>
);

const ErrorState: React.FC<{
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
}> = ({ message, onRetry, retryLabel = "Try Again" }) => (
  <div className="text-center py-8">
    <div className="text-red-600 text-sm mb-3">{message}</div>
    {onRetry && (
      <button
        onClick={onRetry}
        className="px-3 py-1.5 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
      >
        {retryLabel}
      </button>
    )}
  </div>
);

export const QuizView: React.FC<QuizViewProps> = ({ quizId }) => {
  const navigate = useNavigate();
  const dispatch = useDispatch<AppDispatch>();
  const { currentQuiz, questions, loading, error } = useSelector(
    (state: RootState) => state.quiz,
  );

  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState({
    title: "",
    description: "",
    instructions: "",
    status: "draft" as QuizStatus,
    is_public: false,
  });
  const [previewModalOpen, setPreviewModalOpen] = useState(false);
  const [previewQuestion, setPreviewQuestion] = useState<QuizQuestion | null>(
    null,
  );
  const [deleteLoading, setDeleteLoading] = useState<number | null>(null);
  const [bankSelectorOpen, setBankSelectorOpen] = useState(false);
  const [questionModalOpen, setQuestionModalOpen] = useState(false);
  const [selectedBankQuestion, setSelectedBankQuestion] =
    useState<QuestionBankEntry | null>(null);

  const { canManageOwned } = usePermissions();
  // Co-teachers can open the quiz; only its creator or a super admin manages it.
  // Marks on approved/published report cards close the quiz for everyone.
  const { lock } = useMarksLock("quiz", quizId);
  const canManage =
    !!currentQuiz &&
    !lock &&
    (currentQuiz.can_manage ??
      canManageOwned(currentQuiz.created_by, "QUIZZES_MANAGE_ANY"));

  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [resettingAll, setResettingAll] = useState(false);

  // Drag and drop state
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [isReordering, setIsReordering] = useState(false);

  const handlePreview = (question: QuizQuestion) => {
    setPreviewQuestion(question);
    setPreviewModalOpen(true);
  };

  const handleClosePreview = () => {
    setPreviewModalOpen(false);
    setPreviewQuestion(null);
  };

  const handleDragStart = (index: number) => {
    if (!canManage || editing || isReordering) return;
    setDraggedIndex(index);
  };

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (editing || isReordering) return;
    setDragOverIndex(index);
  };

  const handleDragLeave = () => {
    setDragOverIndex(null);
  };

  const handleDrop = async (e: React.DragEvent, dropIndex: number) => {
    e.preventDefault();
    if (
      editing ||
      isReordering ||
      draggedIndex === null ||
      draggedIndex === dropIndex
    ) {
      setDraggedIndex(null);
      setDragOverIndex(null);
      return;
    }

    const newQuestions = [...questions];
    const draggedQuestion = newQuestions[draggedIndex];

    // Remove dragged item and insert at new position
    newQuestions.splice(draggedIndex, 1);
    newQuestions.splice(dropIndex, 0, draggedQuestion);

    // Update order values
    const questionOrders = newQuestions.map((question, index) => ({
      id: question.id,
      order: index + 1,
    }));

    setDraggedIndex(null);
    setDragOverIndex(null);
    setIsReordering(true);

    try {
      await dispatch(reorderQuestions({ quizId, questionOrders })).unwrap();
    } catch (error) {
      console.error("Failed to reorder questions:", error);
      // Refresh questions to revert to original order
      dispatch(fetchQuizQuestions(quizId));
    } finally {
      setIsReordering(false);
    }
  };

  const handleDeleteQuestion = async (questionId: number) => {
    if (
      !confirm(
        "Are you sure you want to delete this question? This action cannot be undone.",
      )
    ) {
      return;
    }

    setDeleteLoading(questionId);
    try {
      await dispatch(deleteQuestion(questionId)).unwrap();
      dispatch(fetchQuizQuestions(quizId));
      toast.success("Question deleted successfully!", {
        position: "top-right",
        autoClose: 3000,
        hideProgressBar: false,
        closeOnClick: true,
        pauseOnHover: true,
        draggable: true,
      });
    } catch (error: any) {
      console.error("Failed to delete question:", error);

      // Extract backend error message clearly
      let errorMessage = "Failed to delete question. Please try again.";

      if (error?.response?.data?.message) {
        // Show the exact backend error message
        errorMessage = `Error: ${error.response.data.message}`;
      } else if (error?.response?.data?.error) {
        errorMessage = `Error: ${error.response.data.error}`;
      } else if (error?.message) {
        errorMessage = `Error: ${error.message}`;
      }

      toast.error(errorMessage, {
        position: "top-right",
        autoClose: 6000, // Slightly longer for error messages
        hideProgressBar: false,
        closeOnClick: true,
        pauseOnHover: true,
        draggable: true,
        // Make error toast more prominent
        style: {
          backgroundColor: "#fee2e2",
          border: "1px solid #fca5a5",
          color: "#dc2626",
        },
      });
    } finally {
      setDeleteLoading(null);
    }
  };

  useEffect(() => {
    dispatch(fetchQuiz(quizId));
    dispatch(fetchQuizQuestions(quizId));

    return () => {
      dispatch(clearCurrentQuiz());
    };
  }, [quizId, dispatch]);

  useEffect(() => {
    if (currentQuiz) {
      setEditForm({
        title: currentQuiz.title,
        description: currentQuiz.description,
        instructions: currentQuiz.instructions || "",
        status: currentQuiz.status,
        is_public: currentQuiz.is_public || false,
      });
    }
  }, [currentQuiz]);

  const handleResetAllSubmissions = async () => {
    if (!currentQuiz) return;
    setResettingAll(true);
    try {
      await axios.delete(`/quizzes/${currentQuiz.id}/submissions/all`);
      toast.success("All submissions and proctoring data deleted");
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to reset submissions");
    } finally {
      setResettingAll(false);
      setShowResetConfirm(false);
    }
  };

  const handleEdit = () => setEditing(true);

  const handleSave = async () => {
    try {
      await dispatch(updateQuiz({ quizId, quizData: editForm })).unwrap();
      setEditing(false);
      toast.success("Quiz updated successfully");
    } catch (error: any) {
      const fieldMessages = Array.isArray(error?.errors)
        ? error.errors.map((e: any) => e.message).join("; ")
        : "";
      // The headline says why (e.g. a broken reference solution), the details say where.
      const headline = error?.message && error.message !== fieldMessages ? error.message : "";
      toast.error([headline, fieldMessages].filter(Boolean).join(" ") || "Failed to update quiz", { autoClose: fieldMessages ? 12000 : undefined });
    }
  };

  const handleCancel = () => {
    setEditing(false);
    if (currentQuiz) {
      setEditForm({
        title: currentQuiz.title,
        description: currentQuiz.description,
        instructions: currentQuiz.instructions || "",
        status: currentQuiz.status,
        is_public: currentQuiz.is_public || false,
      });
    }
  };

  const updateEditForm = (field: string, value: any) => {
    setEditForm((prev) => ({ ...prev, [field]: value }));
  };

  if (loading.quiz || loading.questions) {
    return <LoadingSpinner message="Loading quiz..." />;
  }

  if (error.quiz) {
    return (
      <ErrorState
        message="Failed to load quiz"
        onRetry={() => navigate("/dashboard")}
        retryLabel="Back to Dashboard"
      />
    );
  }

  if (!currentQuiz) {
    return (
      <ErrorState
        message="Quiz not found"
        onRetry={() => navigate("/dashboard")}
        retryLabel="Back to Dashboard"
      />
    );
  }

  return (
    <div className="min-h-screen">
      <div className="">
        <div className="space-y-4">
          <MarksLockBanner lock={lock} />
          {/* Quiz Header */}
          {editing ? (
            <div className="animate-fade-in">
              <QuizEditForm
                editForm={editForm}
                onChange={updateEditForm}
                onSave={handleSave}
                onCancel={handleCancel}
              />
            </div>
          ) : (
            <div className="animate-fade-in">
              <QuizHeader
                quiz={currentQuiz}
                questions={questions}
                editing={editing}
                onEdit={handleEdit}
                onNavigate={navigate}
                onResetAllSubmissions={() => setShowResetConfirm(true)}
                canManage={canManage}
                locked={!!lock}
              />
            </div>
          )}

          {/* Questions Section */}
          <div className="bg-white/80 dark:bg-gray-900/70 backdrop-blur-xl rounded-2xl border border-gray-200/80 dark:border-gray-800/50 card-hover">
            <div className="p-4 md:p-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-4 gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-blue-500 rounded-xl flex items-center justify-center animate-float">
                    <BookOpen className="w-5 h-5 text-white" />
                  </div>
                  <div>
                    <h2 className="text-lg font-bold text-text-primary-light dark:text-text-primary-dark">
                      Questions
                    </h2>
                    <p className="text-xs text-text-secondary-light dark:text-text-secondary-dark">
                      {questions.length} items • {currentQuiz.total_points || 0}{" "}
                      pts
                    </p>
                  </div>
                  {isReordering ? (
                    <span className="text-xs bg-blue-100 text-blue-700 px-3 py-1 rounded-full animate-pulse-glow">
                      Saving...
                    </span>
                  ) : canManage && !editing && questions.length > 1 ? (
                    <span className="text-xs bg-gray-100 text-gray-600 px-3 py-1 rounded-full">
                      Drag to reorder
                    </span>
                  ) : null}
                </div>
                {canManage && (
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => setBankSelectorOpen(true)}
                      className="px-4 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:hover:bg-indigo-900/50 dark:text-indigo-300 rounded-full font-medium transition-all duration-200 focus-ring hover:scale-105"
                    >
                      <Library className="w-4 h-4 inline mr-2" />
                      Add from Bank
                    </button>
                    <button
                      onClick={() => {
                        setSelectedBankQuestion(null);
                        setQuestionModalOpen(true);
                      }}
                      className="btn-facebook px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-full font-normal transition-all duration-200 focus-ring"
                    >
                      <Plus className="w-4 h-4 inline mr-2" />
                      Add Question
                    </button>
                  </div>
                )}
              </div>

              {questions.length > 0 ? (
                <div
                  className="space-y-3"
                  role="list"
                  aria-label="Quiz questions"
                >
                  {isReordering && (
                    <div className="flex items-center justify-center py-3">
                      <div className="animate-spin rounded-full h-4 w-4 border-2 border-blue-600 border-t-transparent"></div>
                      <span className="ml-2 text-sm text-gray-600">
                        Saving...
                      </span>
                    </div>
                  )}
                  <div className="space-y-3">
                    {questions.map((question, index) => (
                      <QuestionCard
                        key={question.id}
                        question={question}
                        index={index}
                        onPreview={() => handlePreview(question)}
                        onEdit={() => {
                          setSelectedBankQuestion(
                            question.questionBank || null,
                          );
                          setQuestionModalOpen(true);
                        }}
                        onDelete={() => handleDeleteQuestion(question.id)}
                        isDeleting={deleteLoading === question.id}
                        isDragging={draggedIndex === index}
                        isDragOver={dragOverIndex === index}
                        onDragStart={() => handleDragStart(index)}
                        onDragOver={(e) => handleDragOver(e, index)}
                        onDragLeave={handleDragLeave}
                        onDrop={(e) => handleDrop(e, index)}
                        editing={editing}
                        isReordering={isReordering}
                        readOnly={!canManage}
                      />
                    ))}
                  </div>
                </div>
              ) : !canManage ? (
                <p className="pb-8 text-center text-sm text-text-secondary-light dark:text-text-secondary-dark">
                  This quiz has no questions yet.
                </p>
              ) : (
                <EmptyQuestionsState
                  onAddQuestion={() => {
                    setSelectedBankQuestion(null);
                    setQuestionModalOpen(true);
                  }}
                />
              )}
            </div>
          </div>

          {/* Question Preview Modal */}
          {previewQuestion && (
            <QuestionPreviewModal
              isOpen={previewModalOpen}
              onClose={handleClosePreview}
              question={previewQuestion}
              questionNumber={
                questions.findIndex((q) => q.id === previewQuestion.id) + 1
              }
            />
          )}

          {/* Question Bank Selector Modal */}
          {currentQuiz && (
            <QuestionBankSelectorModal
              isOpen={bankSelectorOpen}
              onClose={() => setBankSelectorOpen(false)}
              courseId={currentQuiz.course_id}
              quizId={quizId}
              onQuestionsAssigned={() => {
                dispatch(fetchQuizQuestions(quizId));
                dispatch(fetchQuiz(quizId)); // Updates total_points
              }}
            />
          )}

          {/* Question Bank CRUD Modal */}
          {currentQuiz && (
            <QuestionBankModal
              isOpen={questionModalOpen}
              onClose={() => setQuestionModalOpen(false)}
              courseId={currentQuiz.course_id}
              quizId={quizId}
              question={selectedBankQuestion}
              onSuccess={() => {
                dispatch(fetchQuizQuestions(quizId));
                dispatch(fetchQuiz(quizId));
              }}
            />
          )}
        </div>
      </div>

      {/* Reset All Submissions Confirmation */}
      {showResetConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
          <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-2xl p-6 max-w-sm w-full mx-4 shadow-2xl">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 bg-red-100 dark:bg-red-900/30 rounded-full flex items-center justify-center flex-shrink-0">
                <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-text-primary-light dark:text-text-primary-dark">
                  Reset All Submissions
                </h3>
                <p className="text-xs text-text-secondary-light dark:text-text-secondary-dark/70">
                  This action cannot be undone
                </p>
              </div>
            </div>
            <p className="text-sm text-text-secondary-light dark:text-text-secondary-dark mb-6">
              This will permanently delete <strong>all student submissions</strong> and all proctoring data for <strong>{currentQuiz?.title}</strong>.
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => setShowResetConfirm(false)}
                disabled={resettingAll}
                className="flex-1 px-4 py-2 text-sm font-medium border border-gray-200 dark:border-gray-700 rounded-xl hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                onClick={handleResetAllSubmissions}
                disabled={resettingAll}
                className="flex-1 px-4 py-2 text-sm font-medium bg-red-600 hover:bg-red-700 text-white rounded-xl transition-colors disabled:opacity-50"
              >
                {resettingAll ? "Deleting..." : "Delete All"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default QuizView;
