import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import ManualScoreEntry from "../components/ReportCard/ManualScoreEntry";
import QuizResultsView from "../components/Quizzes/results/QuizResultsView";
import { buildRows, buildStats } from "../components/Quizzes/results/model";
import { fetchMarksLock, type MarksLock } from "../hooks/useMarksLock";
import { ManualAssessmentApiService, type ManualAssessment } from "../services/manualAssessmentApi";
import axios from "../utils/axiosConfig";

vi.mock("react-toastify", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("../services/manualAssessmentApi", async (orig) => {
  const m = await orig<typeof import("../services/manualAssessmentApi")>();
  return { ...m, ManualAssessmentApiService: { ...m.ManualAssessmentApiService, getScores: vi.fn(), upsertScores: vi.fn() } };
});
const store = new Map<string, string>();
Object.defineProperty(window, "localStorage", {
  configurable: true,
  value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() },
});

const lock = (over: Partial<MarksLock>): MarksLock => ({ kind: "manual", id: 5, cards: 1, published: 1, periods: ["Term 1 2026 - 2027"], mis_ids: [1], local_ids: [101], ...over });
const answer = (locks: MarksLock[]) => vi.spyOn(axios, "get").mockResolvedValue({ data: { data: { locks } } });
const students = [
  { student_id: 1, name: "Keza Sample" },
  { student_id: 2, name: "Manzi Sample" },
];
const assessment = { id: 5, title: "Class work 1", max_score: 20 } as unknown as ManualAssessment;

beforeEach(() => {
  vi.restoreAllMocks();
  store.clear();
  vi.mocked(ManualAssessmentApiService.getScores).mockResolvedValue({ success: true, data: [{ student_id: 1, score: 15 }] } as never);
  vi.mocked(ManualAssessmentApiService.upsertScores).mockResolvedValue({ success: true } as never);
});

describe("published marks are read-only", () => {
  it("asks for many locks in one request", async () => {
    const get = answer([lock({ id: 5 })]);
    const [a, b] = await Promise.all([fetchMarksLock("manual", 5), fetchMarksLock("quiz", 9)]);
    expect(a?.cards).toBe(1);
    expect(b).toBeNull();
    expect(get).toHaveBeenCalledTimes(1);
    expect(get.mock.calls[0][1]).toEqual({ params: { items: "manual:5,quiz:9" } });
  });

  it("shows a locked student's mark without an input and saves only the others", async () => {
    answer([lock({})]);
    render(<ManualScoreEntry assessment={assessment} students={students} />);
    expect(await screen.findByTestId("locked-1")).toHaveTextContent("15 / 20");
    expect(screen.queryByLabelText(/Mark for Keza Sample/)).not.toBeInTheDocument();
    expect(screen.getByTestId("marks-lock-banner")).toHaveTextContent("1 of 2 students can still be marked.");
    fireEvent.change(screen.getByLabelText(/Mark for Manzi Sample/), { target: { value: "12" } });
    fireEvent.click(screen.getByTestId("save-marks"));
    await waitFor(() => expect(ManualAssessmentApiService.upsertScores).toHaveBeenCalledWith(5, { scores: [{ student_id: 2, score: 12, status: "scored" }] }));
  });

  it("has nothing to save when every student's card is published", async () => {
    answer([lock({ cards: 2, published: 2, mis_ids: [1, 2] })]);
    render(<ManualScoreEntry assessment={assessment} students={students} />);
    expect(await screen.findByTestId("locked-2")).toHaveTextContent("No mark");
    expect(screen.queryByTestId("save-marks")).not.toBeInTheDocument();
    expect(screen.queryByText("Fill max")).not.toBeInTheDocument();
  });

  it("quiz results: only students whose card isn't out can be graded or deleted", () => {
    const sub = (student_id: number, submission_id: number) => ({ student_id, student_name: `Learner ${student_id}`, completed_at: null, time_taken: 60, total_score: 8, max_score: 10, percentage: 80, status: "completed" as const, grade_status: "graded" as const, attempt_number: 1, submission_id });
    const rows = buildRows([sub(101, 11), sub(102, 12)], null);
    render(
      <MemoryRouter>
        <QuizResultsView title="Quiz" loading={false} error={null} rows={rows} stats={buildStats(rows, null)} rosterLoading={false} canGrade canManage lock={lock({ kind: "quiz" })} viewOnly={false} deletingId={null} resettingAll={false}
          onBack={vi.fn()} onRetry={vi.fn()} onRecord={vi.fn()} onResetAll={vi.fn()} onView={vi.fn()} onAdjust={vi.fn()} onDelete={vi.fn()} />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("view-11")).toBeInTheDocument();
    expect(screen.queryByTestId("adjust-11")).not.toBeInTheDocument();
    expect(screen.queryByTestId("delete-11")).not.toBeInTheDocument();
    expect(screen.getByTestId("adjust-12")).toBeInTheDocument();
    expect(screen.getByTestId("delete-12")).toBeInTheDocument();
    expect(screen.queryByTestId("results-reset")).not.toBeInTheDocument();
  });
});
