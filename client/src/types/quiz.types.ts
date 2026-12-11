// Frontend quiz types - matching the backend types but adapted for React

export type QuestionType =
  | "single_choice"
  | "multiple_choice"
  | "true_false"
  | "matching"
  | "fill_blank"
  | "dropdown"
  | "numerical"
  | "algorithmic"
  | "short_answer"
  | "coding"
  | "logical_expression"
  | "drag_drop"
  | "ordering"
  | "tmcode_practical";

export type DifficultyLevel = "EASY" | "MEDIUM" | "DIFFICULT";

export interface BloomsTaxonomyLevel {
  id: number;
  name: string;
  description?: string | null;
  level_order: number;
  created_at?: string;
  updated_at?: string;
}

export type QuizStatus = "draft" | "published" | "completed";
export type QuizType = "Assessment" | "Homework" | "Quiz" | "Exam";
export type AttemptStatus =
  | "in_progress"
  | "completed"
  | "timed_out"
  | "abandoned";
export type SubmissionStatus =
  | "in_progress"
  | "completed"
  | "timed_out"
  | "abandoned";
export type GradeStatus = "pending" | "graded" | "auto_graded";

// Question data interfaces
export interface SingleChoiceData {
  options: string[];
  correct_option_index: number;
}

export interface MultipleChoiceData {
  options: string[];
  correct_option_indices: number[];
  min_selections?: number;
  max_selections?: number;
}

export interface TrueFalseData {
  correct_answer: boolean;
}

export interface MatchingData {
  left_items: Array<{ id: string; text: string; image?: string }>;
  right_items: Array<{ id: string; text: string; image?: string }>;
  correct_matches: Record<string, string>;
}

export interface FillBlankData {
  text_with_blanks: string;
  acceptable_answers: Array<{
    blank_index: number;
    answers: string[];
    case_sensitive?: boolean;
  }>;
}

export interface DropdownData {
  text_with_dropdowns: string;
  dropdown_options: Array<{
    dropdown_index: number;
    options: string[];
  }>;
}

export interface NumericalData {
  correct_answer: number;
  tolerance?: number;
  precision?: number;
  units?: string;
  acceptable_range?: {
    min: number;
    max: number;
  };
}

export interface AlgorithmicData {
  algorithm_description: string;
  algorithm_code?: string;
  input_format: string;
  output_format: string;
  constraints?: string;
  /** Language the editor opens in (a judge language). */
  language?: string;
  /** Other languages the student may answer in. */
  allowed_languages?: string[];
  starter_code?: string;
  test_cases: Array<{
    id: string;
    input: string;
    expected_output: string;
    is_hidden: boolean;
    points: number;
    explanation?: string;
  }>;
}

export interface ShortAnswerData {
  max_length?: number;
  keywords?: string[];
  sample_answer?: string;
}

export interface CodingData {
  language: string;
  starter_code?: string;
  test_cases: Array<{
    id: string;
    input: string;
    expected_output: string;
    is_hidden: boolean;
    points: number;
    explanation?: string;
    time_limit?: number;
    memory_limit?: number;
  }>;
  constraints?: string;
  /** Seconds. */
  time_limit?: number;
  /** MB (questions saved before 2026-10 hold KB, e.g. 256000; read with care). */
  memory_limit?: number;
  allowed_languages?: string[];
  project_mode?: boolean;
  project_files?: Array<{
    name: string;
    content: string;
    language: string;
    is_entry_point?: boolean;
  }>;
  template_id?: string;
  /** Teacher's own solution: fills expected outputs and checks the tests. Never sent to students. */
  reference_solution?: string;
  /** The catalog starter the question was set up from. */
  starter_id?: string;
  /** How answers are checked: input/output tests (default) or the teacher's unit tests. */
  check_with?: "io" | "unit";
  /** The teacher's unit-test files (check_with "unit"). Never sent to students. */
  unit_test_files?: Array<{ path: string; content: string }>;
}

export interface LogicalExpressionData {
  expression_format: string;
  variables: Array<{
    name: string;
    description: string;
    type?: "boolean" | "number" | "string";
  }>;
  truth_table?: Array<{
    inputs: Record<string, any>;
    output: boolean;
  }>;
  correct_expression: string;
}

export interface DragDropData {
  background_image?: string;
  drop_zones: Array<{
    id: string;
    x: number;
    y: number;
    width: number;
    height: number;
    correct_items: string[];
    label?: string;
  }>;
  draggable_items: Array<{
    id: string;
    text: string;
    image?: string;
    value: string;
  }>;
}

export interface OrderingData {
  items: Array<{
    id: string;
    text: string;
    image?: string;
    order: number;
  }>;
  allow_partial_credit?: boolean;
}

export type QuestionDataType =
  | SingleChoiceData
  | MultipleChoiceData
  | TrueFalseData
  | MatchingData
  | FillBlankData
  | DropdownData
  | NumericalData
  | AlgorithmicData
  | ShortAnswerData
  | CodingData
  | LogicalExpressionData
  | DragDropData
  | OrderingData
  | TmcodePracticalData;

/** tmcode_practical: answered with a TMCode project, graded by the teacher with criteria. */
export interface TmcodePracticalData {
  kind: "practical" | "case_study";
  language: string | null;
  instructions: string;
  starter_project_id: number | null;
  starter_revision_id: number | null;
  rubric: { criteria: string; description?: string | null; max_score: number }[];
}

export interface TmcodePracticalAnswer {
  project_id: number;
  link_id: number;
  revision_id: number | null;
  revision_number: number | null;
}

// Answer interfaces
export interface SingleChoiceAnswer {
  selected_option_index: number;
}

export interface MultipleChoiceAnswer {
  selected_option_indices: number[];
}

export interface TrueFalseAnswer {
  selected_answer: boolean;
}

export interface MatchingAnswer {
  matches: Record<string, string>;
}

export interface FillBlankAnswer {
  answers: Array<{ blank_index: number; answer: string }>;
}

export interface DropdownAnswer {
  selections: Array<{ dropdown_index: number; selected_option: string }>;
}

export interface NumericalAnswer {
  answer: number;
  units?: string;
}

/**
 * Algorithmic questions are answered with code, like coding questions.
 * `solution` is the legacy (retired trace/predict widget) field.
 */
export interface AlgorithmicAnswer {
  code?: string;
  solution?: string;
  language: string;
}

export interface ShortAnswerAnswer {
  answer: string;
}

export interface CodingAnswer {
  code: string;
  language: string;
}

export interface LogicalExpressionAnswer {
  expression: string;
  variables?: Array<{ name: string; value: boolean }>;
}

export interface DragDropAnswer {
  placements: Record<string, string>;
}

export interface OrderingAnswer {
  ordered_item_ids: string[];
}

export type AnswerDataType =
  | SingleChoiceAnswer
  | MultipleChoiceAnswer
  | TrueFalseAnswer
  | MatchingAnswer
  | FillBlankAnswer
  | DropdownAnswer
  | NumericalAnswer
  | AlgorithmicAnswer
  | ShortAnswerAnswer
  | CodingAnswer
  | LogicalExpressionAnswer
  | DragDropAnswer
  | OrderingAnswer
  | TmcodePracticalAnswer;

// Quiz interfaces
export interface Quiz {
  id: number;
  title: string;
  description: string;
  instructions?: string | null;
  status: QuizStatus;
  type: QuizType;
  /**
   * Optional overall duration in minutes. When set, the whole attempt runs on
   * one countdown (per-question durations are ignored); null = per-question.
   */
  time_limit?: number | null;
  max_attempts?: number | null;
  passing_score?: number | null;
  show_results_immediately: boolean;
  randomize_questions: boolean;
  show_correct_answers: boolean;
  enable_automatic_grading?: boolean;
  require_manual_grading?: boolean;
  start_date?: string | null;
  end_date?: string | null;
  course_id: number;
  created_by: number;
  /** From GET /quizzes/:id: the caller created it or is a super admin. */
  can_manage?: boolean;
  quizCreator?: { id: number; first_name: string; last_name: string; email?: string };
  created_at: string;
  updated_at: string;
  course?: {
    id: number;
    title: string;
    code: string;
  };
  creator?: {
    id: number;
    first_name: string;
    last_name: string;
    email: string;
  };
  questions?: QuizQuestion[];
  total_questions?: number;
  total_points?: number;
  is_available?: boolean;
  is_active?: boolean;
  is_public?: boolean;
  /** AI for students inside the quiz, as the teacher set it. */
  ai_mode?: "off" | "hints" | "full";
  ai_help?: unknown;
  ai_own_tools?: boolean;
  /** Student view only (GET /quizzes/:id without edit rights). */
  student_state?: StudentQuizState;
  question_count?: number;
}

export interface QuestionBankEntry {
  id: number;
  course_id: number;
  question_type: QuestionType;
  question_text: string;
  question_data: QuestionDataType;
  correct_answer?: object | null;
  explanation?: string | null;
  attachments?: Array<{
    name: string;
    url: string;
    type: string;
    size?: number;
  }> | null;
  created_by: number;
  /** Set by the list endpoint: the caller created it / may edit or delete it. */
  is_own?: boolean;
  can_manage?: boolean;
  blooms_taxonomy_level_id?: number | null;
  tags?: string[] | null;
  difficulty_level?: DifficultyLevel | null;
  time_limit_seconds?: number | null;
  scheme_of_work_entry_id?: number | null;
  scheme_of_work_entry_title?: string | null;
  class_group_id?: number | null;
  bloomsLevel?: BloomsTaxonomyLevel | null;
  created_at: string;
  updated_at: string;
}

export interface QuizQuestion {
  id: number;
  quiz_id: number;
  question_id: number; // FK → question_bank
  order: number;
  points: number;
  is_required: boolean;
  created_at: string;
  updated_at: string;
  // Deprecated direct access - use questionBank instead
  question_text?: string;
  question_type?: QuestionType;
  question_data?: QuestionDataType;
  explanation?: string | null;
  correct_answer?: any;
  attachments?: any;
  tags?: string[] | null;
  difficulty_level?: DifficultyLevel | null;
  blooms_taxonomy_level_id?: number | null;
  time_limit_seconds?: number | null;
  bloomsLevel?: BloomsTaxonomyLevel | null;
  // Joined question content from question_bank
  questionBank?: QuestionBankEntry;
  quiz?: Quiz;
  attempts?: QuizAttempt[];
}

export interface StudentQuizState {
  availability: {
    state: "open" | "not_open" | "closed" | "unpublished";
    opens_at: string | null;
    closes_at: string | null;
  };
  attempts: {
    max_attempts: number | null;
    attempts_used: number;
    attempts_left: number | null;
    in_progress_submission_id: number | null;
    current_attempt_number: number;
    can_start_new_attempt: boolean;
    last_finished_submission_id: number | null;
  };
  enrolled: boolean;
  can_start: boolean;
  blocked_reason: string | null;
  /** The quiz must be taken in Safe Exam Browser (questions are withheld until it is). */
  lockdown?: {
    required: boolean;
    satisfied: boolean;
    config_key_set: boolean;
  };
}

export interface QuizAttempt {
  id: number;
  quiz_id: number;
  question_id: number;
  student_id: number;
  submission_id?: number;
  answer_data: AnswerDataType;
  is_correct?: boolean;
  points_earned?: number;
  time_taken?: number;
  status: AttemptStatus;
  started_at: string;
  completed_at?: string;
  created_at: string;
  updated_at: string;
  question?: QuizQuestion;
  quiz?: Quiz;
  student?: {
    id: number;
    first_name: string;
    last_name: string;
    email: string;
  };
}

export interface QuizSubmission {
  id: number;
  quiz_id: number;
  student_id: number;
  total_score: number;
  max_score: number;
  percentage: number;
  status: SubmissionStatus;
  grade_status: GradeStatus;
  time_taken: number;
  started_at: string;
  completed_at?: string;
  graded_at?: string;
  graded_by?: number;
  feedback?: string;
  passed: boolean;
  attempt_number: number;
  created_at: string;
  updated_at: string;
  quiz?: Quiz;
  student?: {
    id: number;
    first_name: string;
    last_name: string;
    email: string;
  };
  grader?: {
    id: number;
    first_name: string;
    last_name: string;
  };
  attempts?: QuizAttempt[];
}

// API Request/Response interfaces
/**
 * Payload for POST /courses/:courseId/quizzes. Mirrors
 * server/src/validations/quiz.validation.ts.
 */
export interface CreateQuizRequest {
  title: string;
  description: string;
  course_id?: number;
  instructions?: string | null;
  type: QuizType;
  status?: QuizStatus;
  max_attempts?: number | null;
  /** Overall duration in minutes; null = each question uses its own. */
  time_limit?: number | null;
  passing_score?: number | null;
  show_results_immediately: boolean;
  randomize_questions: boolean;
  show_correct_answers: boolean;
  enable_automatic_grading?: boolean;
  require_manual_grading?: boolean;
  /** ISO 8601 instant, or null to clear. */
  start_date?: string | null;
  end_date?: string | null;
  is_public?: boolean;
  /** AI for students inside the quiz: off (default), hints only, or the full assistant. */
  ai_mode?: "off" | "hints" | "full";
  /** AI layers: Learning's knobs and Industrial's "students' own AI tools". */
  ai_help?: import("../services/aiApi").AiHelp | null;
  ai_own_tools?: boolean;
}

export interface UpdateQuizRequest extends Partial<CreateQuizRequest> {
  status?: QuizStatus;
}

export interface CreateQuestionRequest {
  // Option 1: reference an existing bank question by id
  question_id?: number;
  // Option 2: provide full content (creates new bank entry)
  question_type?: QuestionType;
  question_text?: string;
  question_data?: QuestionDataType;
  correct_answer?: object | null;
  explanation?: string | null;
  attachments?: Array<{
    name: string;
    url: string;
    type: string;
    size?: number;
  }> | null;
  blooms_taxonomy_level_id?: number | null;
  tags?: string[] | null;
  difficulty_level?: DifficultyLevel | null;
  // Quiz assignment fields
  points: number;
  order: number;
  time_limit_seconds: number;
  is_required: boolean;
}

export interface CreateCourseQuestionRequest {
  question_type: QuestionType;
  question_text: string;
  question_data: QuestionDataType;
  correct_answer?: object | null;
  explanation?: string | null;
  attachments?: Array<{
    name: string;
    url: string;
    type: string;
    size?: number;
  }> | null;
  blooms_taxonomy_level_id?: number | null;
  tags?: string[] | null;
  difficulty_level?: DifficultyLevel | null;
  time_limit_seconds?: number | null;
  scheme_of_work_entry_id?: number | null;
  scheme_of_work_entry_title?: string | null;
}

export interface SchemeOfWorkEntry {
  entry_id: number;
  scheme_id: number;
  week_number?: string;
  start_date: string;
  end_date: string;
  topic: string;
  sub_topic?: string;
  objective?: string;
  methodology?: string;
  resources?: string;
  evaluation?: string;
  is_completed?: number;
  created_at?: string;
}

export interface StartQuizAttemptRequest {
  quiz_id: number;
}

export interface SubmitQuestionAnswerRequest {
  question_id: number;
  answer_data: AnswerDataType;
}

export interface SubmitQuizRequest {
  submission_id: number;
}

// Grading interfaces
export interface GradingResult {
  is_correct: boolean;
  points_earned: number;
  feedback?: string;
  detailed_feedback?: Record<string, any>;
}

// Analytics interfaces
export interface QuizAnalytics {
  quiz_id: number;
  quiz_title: string;
  total_submissions: number;
  average_score: number;
  highest_score: number;
  lowest_score: number;
  pass_rate: number;
  question_analytics: Array<{
    question_id: number;
    question_text: string;
    total_attempts: number;
    correct_attempts: number;
    average_points: number;
    total_points_earned: number;
    correct_rate: number;
    difficulty_score: number;
  }>;
  student_analytics: Array<{
    student_id: number;
    student_name: string | null;
    student_email: string;
    attempts: number;
    total_score: number;
    best_score: number;
    total_time: number;
    last_attempt: string | null;
    average_score: number;
  }>;
  generated_at: string;
}

export interface StudentPerformance {
  student_id: number;
  student_name: string;
  attempts: number;
  best_score: number;
  average_score: number;
  total_time: number;
  last_attempt?: string;
}

// Component prop interfaces
export interface QuestionComponentProps {
  question: QuizQuestion;
  answer?: AnswerDataType;
  onAnswerChange: (answer: AnswerDataType, forceSave?: boolean) => void;
  disabled?: boolean;
  showCorrectAnswer?: boolean;
  timeRemaining?: number;
  onStart?: () => void;
  onToggleFullscreen?: (isFullscreen: boolean) => void;
  submissionId?: number;
  isFullscreen?: boolean;
  isStarted?: boolean;
  onNext?: () => void;
  /** Read-only review (results pages): code questions show the code, not the IDE. */
  readOnlyReview?: boolean;
}

export interface QuizAttemptProps {
  submissionId: number;
  quiz: Quiz;
  onComplete: (results: any) => void;
  onTimeUp?: () => void;
}
