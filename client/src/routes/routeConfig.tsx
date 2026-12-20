import type React from "react";
import type { ReactNode } from "react";
import { Navigate, useLocation, useParams } from "react-router-dom";
import type { LucideIcon } from "lucide-react";
import {
  LayoutDashboard,
  BookOpen,
  ClipboardList,
  FileText,
  ScrollText,
  Users,
  ShieldCheck,
  Database,
  GraduationCap,
  BarChart3,
  User as UserIcon,
  Radio,
  Award,
  Library,
  Trophy,
  MonitorDot,
  ListChecks,
  Code2,
  ClipboardCheck,
  Cpu,
  Sparkles,
  FileBarChart,
  Eraser,
} from "lucide-react";

import { usePermissions } from "../hooks/usePermissions";
import { lazyPage } from "./lazyPage";

// Every page loads on first visit (see lazyPage), so the quiz page doesn't
// wait for all the others.
const Dashboard = lazyPage(() => import("../components/Dashboard/Dashboard"));
const Courses = lazyPage(() => import("../components/Courses/Courses"));
const AssignmentsPage = lazyPage(() => import("../pages/AssignmentsPage"));
const AiDraftsPage = lazyPage(() => import("../pages/AiDraftsPage"));
const SubmissionsPage = lazyPage(() => import("../pages/SubmissionsPage"));
const CourseDetails = lazyPage(() => import("../components/Courses/CourseDetails"));
const AssignmentDetails = lazyPage(() => import("../components/Assignments/AssignmentDetails"));
const CreateAssignmentPage = lazyPage(() => import("../components/Assignments/CreateAssignmentPage"));
const StudentDetails = lazyPage(() => import("../components/Students/StudentDetails"));
const Students = lazyPage(() => import("../components/Students/Students"));
const UpdateAssignmentPage = lazyPage(() => import("../components/Assignments/UpdateAssignmentPage"));
const EditQuestionPage = lazyPage(() => import("../components/Quizzes/EditQuestionPage"));
const QuizView = lazyPage(() => import("../components/Quizzes/QuizView"));
const QuizTaker = lazyPage(() => import("../components/Quizzes/QuizTaker"));
const QuizResults = lazyPage(() => import("../components/Quizzes/QuizResults"));
const CreateQuestionPage = lazyPage(() => import("../components/Quizzes/CreateQuestionPage"));
const Profile = lazyPage(() => import("../components/Profile/Profile"));
const QuizTakingPage = lazyPage(() => import("../pages/QuizTakingPage"));
const QuizResultsPage = lazyPage(() => import("../pages/QuizResultsPage"));
const QuizSubmissionsPage = lazyPage(() => import("../pages/QuizSubmissionsPage"));
const PaperSheetsPage = lazyPage(() => import("../pages/PaperSheetsPage"));
const StudentQuizzesPage = lazyPage(() => import("../pages/StudentQuizzesPage"));
const CreateQuizPage = lazyPage(() => import("../components/Quizzes/CreateQuizPage"));
const EditQuizPage = lazyPage(() => import("../components/Quizzes/EditQuizPage"));
const QuizProctoringPage = lazyPage(() => import("../components/Quizzes/QuizProctoringPage"));
const QuizAnalyticsPage = lazyPage(() => import("../components/Quizzes/QuizAnalyticsPage"));
const QuizProctoringSettingsPage = lazyPage(() => import("../components/Quizzes/QuizProctoringSettingsPage"));
const QuizProctoringMonitoringPage = lazyPage(() => import("../components/Quizzes/QuizProctoringMonitoringPage"));
const QuizProctoringAnalyticsPage = lazyPage(() => import("../components/Quizzes/QuizProctoringAnalyticsPage"));
const LiveProctoringDashboard = lazyPage(() =>
  import("../components/Proctoring").then((m) => ({ default: m.LiveProctoringDashboard })),
);
const QuizListPage = lazyPage(() => import("../pages/QuizListPage"));
const QuizzesPage = lazyPage(() => import("../pages/QuizzesPage"));
const CourseReportsPage = lazyPage(() => import("../pages/CourseReportsPage"));
const StudentReportsPage = lazyPage(() => import("../pages/StudentReportsPage"));
const SubjectGradesPage = lazyPage(() => import("../pages/SubjectGradesPage"));
const SubjectAssessmentReportPage = lazyPage(() => import("../pages/SubjectAssessmentReportPage"));
const GeneralAttributesPage = lazyPage(() => import("../pages/GeneralAttributesPage"));
const ReportCardsPage = lazyPage(() => import("../pages/ReportCardsPage"));
const MarksCleanupPage = lazyPage(() => import("../pages/MarksCleanupPage"));
const ReportCardWorkbenchPage = lazyPage(() => import("../pages/ReportCardWorkbenchPage"));
const MyReportCardCommentsPage = lazyPage(() => import("../pages/MyReportCardCommentsPage"));
const ClassCommentsPage = lazyPage(() => import("../pages/ClassCommentsPage"));
const MyReportCardsPage = lazyPage(() => import("../pages/MyReportCardsPage"));
const ReportCardSettingsPage = lazyPage(() => import("../pages/ReportCardSettingsPage"));
const ReportCardTemplatesPage = lazyPage(() => import("../pages/ReportCardTemplatesPage"));
// Report Card Studio: one-screen editor for a template (lazy chunk, behind the studio.enabled setting).
const ReportCardStudioPage = lazyPage(() => import("../features/reportCardStudio/shell/StudioPage"));
const SchoolReportsPage = lazyPage(() => import("../pages/SchoolReportsPage"));
const BloomsTaxonomyManagementPage = lazyPage(() => import("../components/Quizzes/BloomsTaxonomyManagementPage"));
const QuestionBankPage = lazyPage(() => import("../pages/QuestionBankPage"));
const QuestionEditPage = lazyPage(() => import("../pages/questionBank/QuestionEditPage"));
const QuestionBankHubPage = lazyPage(() => import("../pages/QuestionBankHubPage"));
const SubmissionDetailPage = lazyPage(() => import("../pages/SubmissionDetailPage"));
const GradesPage = lazyPage(() => import("../pages/GradesPage"));
const AssessmentMarksPage = lazyPage(() => import("../pages/AssessmentMarksPage"));
const DatabaseManagementPage = lazyPage(() => import("../pages/DatabaseManagementPage"));
const RolesPermissionsPage = lazyPage(() => import("../pages/Admin/RolesPermissionsPage"));
const CodeRunnerPage = lazyPage(() => import("../pages/Admin/CodeRunnerPage"));
const AiSettingsPage = lazyPage(() => import("../pages/Admin/AiSettingsPage"));
const ToGradePage = lazyPage(() => import("../pages/grading/ToGradePage"));
const PlaygroundPage = lazyPage(() => import("../pages/code/PlaygroundPage"));
const ProjectEditorPage = lazyPage(() => import("../pages/code/ProjectEditorPage"));
const StartersPage = lazyPage(() => import("../pages/code/StartersPage"));
const AssignmentWorkPage = lazyPage(() => import("../pages/code/AssignmentWorkPage"));
const RankingPage = lazyPage(() => import("../pages/RankingPage"));
const AdminSubjectsPage = lazyPage(() => import("../pages/AdminSubjectsPage"));
const ProjectsPage = lazyPage(() => import("../pages/ProjectsPage"));
const ProjectDetailPage = lazyPage(() => import("../pages/ProjectDetailPage"));
const ProjectMonitorPage = lazyPage(() => import("../pages/ProjectMonitorPage"));
const PracticalGradingPage = lazyPage(() => import("../pages/PracticalGradingPage"));

// School-wide viewers get the subjects report; everyone else their course grid.
const CoursesEntry = () => {
  const { can } = usePermissions();
  return can("DASHBOARD_VIEW_ADMIN") ? <AdminSubjectsPage /> : <Courses />;
};

// Wrapper components for routes that need useParams
const QuizViewWrapper = () => {
  const { quizId } = useParams<{ quizId: string }>();
  return <QuizView quizId={parseInt(quizId!)} />;
};

const QuizTakerWrapper = () => {
  const { submissionId } = useParams<{ submissionId: string }>();
  return <QuizTaker submissionId={parseInt(submissionId!)} />;
};

const EditQuestionPageWrapper = () => {
  const { quizId, questionId } = useParams<{
    quizId: string;
    questionId: string;
  }>();
  return (
    <EditQuestionPage
      quizId={parseInt(quizId!)}
      questionId={parseInt(questionId!)}
    />
  );
};

const CreateQuestionPageWrapper = () => {
  const { quizId } = useParams<{ quizId: string }>();
  return <CreateQuestionPage quizId={parseInt(quizId!)} />;
};

const QuizResultsWrapper = () => {
  const { submissionId } = useParams<{ submissionId: string }>();
  return <QuizResults submissionId={parseInt(submissionId!)} />;
};

/** A moved page: keeps the :params and the query string. */
const Redirect: React.FC<{ to: string }> = ({ to }) => {
  const params = useParams();
  const { search, hash } = useLocation();
  const path = to.replace(/:(\w+)/g, (_, k: string) => encodeURIComponent(params[k] ?? ""));
  return <Navigate to={`${path}${search}${hash}`} replace />;
};

export interface NavItemConfig {
  label: string;
  icon: LucideIcon;
  group: "General" | "Teaching" | "Admin";
  /** Hide the item when the user holds any of these (one item per job, e.g. one "Quizzes"). */
  hideIfCan?: string[];
  /** A live count shown beside the label. */
  badge?: "to_grade";
  /** Highlight the item for every page under this prefix (e.g. "/code"). */
  matchPrefix?: string;
}

export interface AppRoute {
  path: string;
  element: ReactNode;
  /** OR semantics — omit to allow any authenticated user. */
  permissions?: string[];
  /** Full-width layout (bypasses the default content max-width), e.g. data tables. */
  fullWidth?: boolean;
  /** Edge-to-edge layout — also strips the shell's content padding, e.g. a
   * video-wall/monitoring surface that should touch the viewport edges. */
  noPadding?: boolean;
  /** Renders standalone, without the app shell (Sidebar/TopBar) — e.g. a
   * fullscreen quiz-taking or editing experience. */
  noLayout?: boolean;
  /** Present only for routes that should appear as a top-level sidebar item. */
  navItem?: NavItemConfig;
}

export const appRoutes: AppRoute[] = [
  {
    path: "/dashboard",
    element: <Dashboard />,
    permissions: ["DASHBOARD_VIEW_ADMIN", "DASHBOARD_VIEW_INSTRUCTOR", "DASHBOARD_VIEW_STUDENT"],
    navItem: { label: "Dashboard", icon: LayoutDashboard, group: "General" },
  },
  { path: "/profile", element: <Profile /> },
  {
    // The server decides whether the caller gets their own position (students,
    // RANKINGS_VIEW_OWN) or a leaderboard (teachers and admins,
    // RANKINGS_VIEW_ALL). Either key opens the page; with neither, the menu
    // item and the route are gone.
    path: "/ranking",
    element: <RankingPage />,
    permissions: ["RANKINGS_VIEW_OWN", "RANKINGS_VIEW_ALL"],
    navItem: { label: "Overall Ranking", icon: Trophy, group: "General" },
  },
  {
    path: "/courses",
    element: <CoursesEntry />,
    permissions: ["COURSES_VIEW"],
    navItem: { label: "Courses", icon: BookOpen, group: "General" },
  },
  { path: "/courses/:courseId", element: <CourseDetails />, permissions: ["COURSES_VIEW"] },
  {
    path: "/reports",
    element: <StudentReportsPage />,
    permissions: ["REPORT_CARDS_VIEW_OWN"],
    navItem: { label: "My Reports", icon: Award, group: "General" },
  },
  {
    path: "/courses/:courseId/reports",
    element: <CourseReportsPage />,
    permissions: ["REPORT_CARDS_VIEW_OWN", "REPORT_CARDS_VIEW_ALL"],
  },
  {
    path: "/courses/:courseId/report-card-attributes",
    element: <GeneralAttributesPage />,
    permissions: ["REPORT_CARDS_EDIT"],
  },
  {
    path: "/courses/:courseId/question-bank",
    element: <QuestionBankPage />,
    permissions: ["QUESTION_BANK_VIEW"],
  },
  {
    // Creating or editing a question on a page, not a pop-up.
    path: "/courses/:courseId/question-bank/new",
    element: <QuestionEditPage />,
    permissions: ["QUESTION_BANK_VIEW"],
  },
  {
    path: "/courses/:courseId/question-bank/:questionId/edit",
    element: <QuestionEditPage />,
    permissions: ["QUESTION_BANK_VIEW"],
  },
  {
    path: "/assignments",
    element: <AssignmentsPage />,
    permissions: ["ASSIGNMENTS_VIEW"],
    navItem: { label: "Assignments", icon: ClipboardList, group: "General" },
  },
  {
    path: "/assignments/create",
    element: <CreateAssignmentPage />,
    permissions: ["ASSIGNMENTS_CREATE"],
  },
  {
    path: "/assignments/:assignmentId",
    element: <AssignmentDetails />,
    permissions: ["ASSIGNMENTS_VIEW"],
  },
  {
    path: "/assignments/:assignmentId/edit",
    element: <UpdateAssignmentPage />,
    permissions: ["ASSIGNMENTS_EDIT"],
    noLayout: true,
  },
  {
    path: "/submissions",
    element: <SubmissionsPage />,
    permissions: ["SUBMISSIONS_VIEW_OWN", "SUBMISSIONS_VIEW_ALL"],
    navItem: { label: "Submissions", icon: FileText, group: "General" },
  },
  {
    // Code (CODE_RUNNER_PLAN.md §5): the student's projects. VIEW_ALL /
    // MONITOR holders reach other people's projects read-only, so the
    // project page accepts any of the three keys.
    path: "/code/projects",
    element: <ProjectsPage />,
    permissions: ["PROJECTS_USE", "PROJECTS_VIEW_ALL"],
    navItem: { label: "Code", icon: Code2, group: "General", matchPrefix: "/code" },
  },
  {
    // Full-screen pages (no app shell): practise, or edit a project.
    path: "/code/playground",
    element: <PlaygroundPage />,
    permissions: ["PROJECTS_USE"],
    noLayout: true,
  },
  {
    path: "/code/projects/:id/edit",
    element: <ProjectEditorPage />,
    permissions: ["PROJECTS_USE", "PROJECTS_VIEW_ALL", "PROJECTS_MONITOR"],
    noLayout: true,
  },
  {
    // A student's work on a code assignment, full screen.
    path: "/assignments/:assignmentId/work",
    element: <AssignmentWorkPage />,
    permissions: ["PROJECTS_USE"],
    noLayout: true,
  },
  {
    path: "/code/starters",
    element: <StartersPage />,
    permissions: ["PROJECTS_USE", "PROJECTS_VIEW_ALL"],
  },
  {
    path: "/code/projects/:id",
    element: <ProjectDetailPage />,
    permissions: ["PROJECTS_USE", "PROJECTS_VIEW_ALL", "PROJECTS_MONITOR"],
  },
  {
    // To grade: every activity with work waiting, one button to grade it.
    path: "/grading",
    element: <ToGradePage />,
    permissions: ["DASHBOARD_VIEW_INSTRUCTOR"],
    navItem: { label: "To grade", icon: ClipboardCheck, group: "Teaching", badge: "to_grade" },
  },
  {
    path: "/code/live",
    element: <ProjectMonitorPage />,
    permissions: ["PROJECTS_MONITOR"],
    navItem: { label: "Live coding", icon: MonitorDot, group: "Teaching" },
  },
  // Old addresses keep working.
  { path: "/code", element: <Redirect to="/code/projects" /> },
  { path: "/projects", element: <Redirect to="/code/projects" /> },
  { path: "/projects/monitor", element: <Redirect to="/code/live" /> },
  { path: "/projects/:id", element: <Redirect to="/code/projects/:id" /> },
  {
    // Grading workspace for TMCode practicals (assignment or quiz question).
    path: "/grading/:type/:id",
    element: <PracticalGradingPage />,
    permissions: ["PROJECTS_MONITOR", "PROJECTS_VIEW_ALL"],
    // A full-screen page of its own (no app shell underneath).
    noLayout: true,
  },
  // TMCode desktop and older links open the old address.
  { path: "/grading/practical/:type/:id", element: <Redirect to="/grading/:type/:id" /> },
  {
    path: "/students",
    element: <Students />,
    permissions: ["USERS_VIEW_ALL"],
    navItem: { label: "Students", icon: Users, group: "Teaching" },
  },
  {
    path: "/students/:studentId",
    element: <StudentDetails />,
    permissions: ["USERS_VIEW_ALL"],
  },
  { path: "/quizzes/:quizId", element: <QuizViewWrapper />, permissions: ["QUIZZES_EDIT"] },
  {
    path: "/quizzes/:quizId/questions/create",
    element: <CreateQuestionPageWrapper />,
    permissions: ["QUIZZES_EDIT"],
  },
  { path: "/quiz/:submissionId", element: <QuizTakerWrapper />, permissions: ["QUIZZES_ATTEMPT"] },
  {
    path: "/quiz/:submissionId/results",
    element: <QuizResultsWrapper />,
    permissions: ["QUIZZES_VIEW_RESULTS_OWN"],
  },
  {
    path: "/quizzes/:quizId/questions/:questionId/edit",
    element: <EditQuestionPageWrapper />,
    permissions: ["QUIZZES_EDIT"],
  },
  {
    path: "/courses/:courseId/quizzes/create",
    element: <CreateQuizPage />,
    permissions: ["QUIZZES_CREATE"],
  },
  {
    path: "/courses/:courseId/quizzes",
    element: <QuizListPage />,
    permissions: ["QUIZZES_VIEW"],
  },
  {
    path: "/quizzes",
    element: <QuizzesPage />,
    permissions: ["QUIZZES_EDIT"],
    navItem: { label: "Quizzes", icon: ListChecks, group: "General" },
  },
  {
    // Back-compat: older links (e.g. the dashboard shortcut) used /quizzes/public
    path: "/quizzes/public",
    element: <QuizzesPage />,
    permissions: ["QUIZZES_EDIT"],
  },
  {
    path: "/my-quizzes",
    element: <StudentQuizzesPage />,
    permissions: ["QUIZZES_ATTEMPT"],
    // Students' quiz list. Someone who manages quizzes sees "Quizzes" above
    // instead (and can try a quiz as a student from the quiz page).
    navItem: { label: "Quizzes", icon: ListChecks, group: "General", hideIfCan: ["QUIZZES_EDIT"] },
  },
  {
    path: "/quizzes/:id/take",
    element: <QuizTakingPage />,
    permissions: ["QUIZZES_ATTEMPT"],
    noLayout: true,
  },
  {
    path: "/quizzes/:id/results",
    element: <QuizResultsPage />,
    permissions: ["QUIZZES_VIEW_RESULTS_OWN"],
  },
  {
    // Drafts from the teacher's own Claude / ChatGPT (NGA connector): confirmed here.
    path: "/ai-drafts",
    element: <AiDraftsPage />,
    permissions: ["AI_USE"],
  },
  { path: "/ai-drafts/:draftId", element: <AiDraftsPage />, permissions: ["AI_USE"] },
  {
    // Teacher-only hub: every assigned subject's bank in one place
    // (cross-subject dashboard + per-subject question list).
    path: "/question-bank",
    element: <QuestionBankHubPage />,
    permissions: ["QUESTION_BANK_HUB_VIEW"],
    navItem: { label: "Question Bank", icon: Library, group: "Teaching" },
  },
  {
    path: "/proctoring/live",
    element: <LiveProctoringDashboard />,
    permissions: ["PROCTORING_JOIN_LIVE_STREAM"],
    fullWidth: true,
    noPadding: true,
    navItem: { label: "Live Proctoring", icon: Radio, group: "Teaching" },
  },
  {
    path: "/quizzes/:quizId/settings",
    element: <EditQuizPage />,
    permissions: ["QUIZZES_EDIT"],
  },
  {
    path: "/quizzes/:quizId/proctoring",
    element: <QuizProctoringPage />,
    permissions: ["PROCTORING_MANAGE_SETTINGS"],
  },
  {
    path: "/quizzes/:quizId/analytics",
    element: <QuizAnalyticsPage />,
    permissions: ["QUIZZES_VIEW_RESULTS_ALL"],
  },
  {
    path: "/quizzes/:quizId/proctoring/settings",
    element: <QuizProctoringSettingsPage />,
    permissions: ["PROCTORING_MANAGE_SETTINGS"],
  },
  {
    path: "/quizzes/:quizId/proctoring/monitoring",
    element: <QuizProctoringMonitoringPage />,
    permissions: ["PROCTORING_VIEW_SESSIONS"],
  },
  {
    path: "/quizzes/:quizId/proctoring/analytics",
    element: <QuizProctoringAnalyticsPage />,
    permissions: ["PROCTORING_VIEW_ANALYTICS"],
  },
  {
    path: "/quizzes/:quizId/submissions",
    element: <QuizSubmissionsPage />,
    permissions: ["QUIZZES_GRADE"],
  },
  {
    path: "/quizzes/:quizId/paper-sheets",
    element: <PaperSheetsPage />,
    permissions: ["QUIZZES_GRADE"],
  },
  {
    path: "/quizzes/:quizId/submissions/:submissionId",
    element: <SubmissionDetailPage />,
    permissions: ["QUIZZES_GRADE"],
  },
  {
    path: "/grades",
    element: <GradesPage />,
    permissions: ["MANUAL_ASSESSMENTS_VIEW"],
    navItem: { label: "Grades", icon: GraduationCap, group: "Teaching" },
  },
  {
    path: "/grades/subjects/:courseId/report",
    element: <SubjectAssessmentReportPage />,
    permissions: ["COURSES_VIEW_GRADES"],
  },
  {
    path: "/grades/subjects/:courseId",
    element: <SubjectGradesPage />,
    permissions: ["REPORT_CARDS_CREATE", "REPORT_CARDS_EDIT", "REPORT_CARDS_APPROVE"],
  },
  // A student's own report cards, term by term (staff have "Report cards" below).
  {
    path: "/my-report-cards",
    element: <MyReportCardsPage />,
    permissions: ["REPORT_CARDS_VIEW_OWN"],
    navItem: { label: "My report cards", icon: ScrollText, group: "General", hideIfCan: ["REPORT_CARDS_VIEW_ALL"] },
  },
  // Report cards, class by class: draft -> reviewed -> approved -> published.
  {
    path: "/report-cards",
    element: <ReportCardsPage />,
    permissions: ["REPORT_CARDS_VIEW_ALL", "REPORT_CARDS_REVIEW", "REPORT_CARDS_APPROVE", "REPORT_CARDS_COMMENT", "REPORT_CARDS_EDIT"],
    navItem: { label: "Report cards", icon: ClipboardCheck, group: "Teaching" },
  },
  {
    path: "/report-cards/settings",
    element: <ReportCardSettingsPage />,
    // Publishers manage release settings and student access there.
    permissions: ["REPORT_CARDS_APPROVE", "REPORT_CARDS_PUBLISH"],
  },
  // Builders (Normal / TVET) and their card templates.
  {
    path: "/report-cards/templates",
    element: <ReportCardTemplatesPage />,
    permissions: ["REPORT_CARDS_APPROVE", "REPORT_CARD_TEMPLATES_MANAGE"],
  },
  {
    path: "/report-cards/templates/:id",
    element: <ReportCardStudioPage />,
    permissions: ["REPORT_CARDS_APPROVE", "REPORT_CARD_TEMPLATES_MANAGE"],
    noLayout: true,
  },
  // Report Card Studio: a subject teacher's comments across every class of the term (plan 11.2).
  {
    path: "/report-cards/my-comments",
    element: <MyReportCardCommentsPage />,
    permissions: ["REPORT_CARDS_COMMENT", "REPORT_CARDS_EDIT"],
  },
  {
    path: "/report-cards/:classGroupId",
    element: <ReportCardWorkbenchPage />,
    permissions: ["REPORT_CARDS_VIEW_ALL", "REPORT_CARDS_REVIEW", "REPORT_CARDS_APPROVE", "REPORT_CARDS_COMMENT", "REPORT_CARDS_EDIT"],
  },
  {
    path: "/report-cards/:classGroupId/comments",
    element: <ClassCommentsPage />,
    permissions: ["REPORT_CARDS_COMMENT", "REPORT_CARDS_EDIT"],
  },
  {
    path: "/reports/school",
    element: <SchoolReportsPage />,
    permissions: ["REPORT_CARDS_VIEW_ALL"],
    navItem: { label: "School reports", icon: FileBarChart, group: "Teaching" },
  },
  {
    path: "/grades/:assessmentId/marks",
    element: <AssessmentMarksPage />,
    permissions: ["MANUAL_ASSESSMENTS_EDIT"],
  },
  // Super admins: assessments nobody has a mark on, removed from every count.
  {
    path: "/marks-cleanup",
    element: <MarksCleanupPage />,
    permissions: ["ASSIGNMENTS_MANAGE_ANY"],
    navItem: { label: "Empty assessments", icon: Eraser, group: "Admin" },
  },
  {
    path: "/admin/blooms-taxonomy",
    element: <BloomsTaxonomyManagementPage />,
    permissions: ["QUIZZES_CREATE"],
    navItem: { label: "Bloom's Taxonomy", icon: BarChart3, group: "Admin" },
  },
  {
    path: "/admin/database-management",
    element: <DatabaseManagementPage />,
    permissions: ["DATABASE_ADMIN_ACCESS"],
    fullWidth: true,
    navItem: { label: "Database Management", icon: Database, group: "Admin" },
  },
  {
    path: "/admin/code-runner",
    element: <CodeRunnerPage />,
    permissions: ["CODE_RUNNER_ADMIN"],
    navItem: { label: "Code runner", icon: Cpu, group: "Admin" },
  },
  {
    path: "/admin/ai",
    element: <AiSettingsPage />,
    permissions: ["AI_SETTINGS_MANAGE"],
    navItem: { label: "AI: premium & own keys", icon: Sparkles, group: "Admin" },
  },
  {
    path: "/admin/roles-permissions",
    element: <RolesPermissionsPage />,
    permissions: ["ROLES_PERMISSIONS_VIEW", "ROLES_PERMISSIONS_MANAGE"],
    navItem: { label: "Roles & Permissions", icon: ShieldCheck, group: "Admin" },
  },
];

/** Icon used for the Profile link, which isn't part of appRoutes' sidebar
 * items (no navItem) but is always reachable from the top bar avatar menu. */
export const PROFILE_ICON = UserIcon;
