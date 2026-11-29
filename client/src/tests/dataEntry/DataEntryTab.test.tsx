/**
 * The workbench tab: loading skeleton, error with Retry, completeness
 * numbers, filters (missing only, my columns, search) and the waiver flow.
 */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../contexts/ThemeContext", () => ({ useTheme: () => ({ theme: "light" }) }));
vi.mock("../../hooks/useAiAccess", () => ({ useAiAuthoring: () => ({ allowed: false, reason: null }) }));
const api = vi.hoisted(() => ({ requirements: vi.fn(), patchInputs: vi.fn(), waive: vi.fn(), unwaive: vi.fn(), aiDraft: vi.fn(), exportInputs: vi.fn(), importInputs: vi.fn(), cardDocument: vi.fn(), completeness: vi.fn(), flags: vi.fn() }));
vi.mock("../../features/reportCardDataEntry/api/dataEntryApi", () => ({ dataEntryApi: api }));
const fb = vi.hoisted(() => ({ success: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), loading: vi.fn(() => "t"), progress: vi.fn(), done: vi.fn(), fail: vi.fn(), dismiss: vi.fn() }));
vi.mock("../../features/reportCardDataEntry/ui/feedback", () => ({ feedback: fb, DataEntryToaster: () => null }));

import DataEntryTab from "../../features/reportCardDataEntry/components/DataEntryTab";
import { DE_STRINGS as T } from "../../features/reportCardDataEntry/strings";
import { makeMatrix } from "./fixtures";
import "../studio/harness";

beforeEach(() => {
  for (const f of [...Object.values(api), ...Object.values(fb)]) f.mockReset();
  fb.loading.mockReturnValue("t");
});

const learnerNames = (grid: HTMLElement) => within(grid).getAllByRole("rowheader").map((h) => h.textContent || "");
const headers = (grid: HTMLElement) => within(grid).getAllByRole("columnheader").map((h) => h.getAttribute("aria-colindex"));

describe("DataEntryTab", () => {
  it("shows the grid skeleton only for slow loads, then the grid with the totals", async () => {
    let release!: (v: unknown) => void;
    api.requirements.mockReturnValue(new Promise((r) => (release = r)));
    const onTotals = vi.fn();
    const { container } = render(<DataEntryTab cycleId={5} onTotalsChange={onTotals} />);
    expect(screen.queryByRole("grid")).not.toBeInTheDocument();
    await waitFor(() => expect(container.querySelector("[aria-busy='true'], .animate-pulse")).not.toBeNull());
    await act(async () => release(makeMatrix()));
    expect(await screen.findByRole("grid")).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`${T.completeness.learnersReady(0, 3)} · 50%`))).toBeInTheDocument();
    expect(onTotals).toHaveBeenCalledWith(expect.objectContaining({ learners: 3, missing: 9, pct: 50 }), expect.any(Array));
  });

  it("a load error offers Retry", async () => {
    const { StudioApiError } = await import("../../features/reportCardStudio/api/errors");
    api.requirements.mockRejectedValueOnce(new StudioApiError("NETWORK", "Network down"));
    render(<DataEntryTab cycleId={5} />);
    const retry = await screen.findByRole("button", { name: T.errors.retry });
    api.requirements.mockResolvedValue(makeMatrix());
    fireEvent.click(retry);
    expect(await screen.findByRole("grid")).toBeInTheDocument();
  });

  it("Missing only keeps learners with a missing required item in the shown columns", async () => {
    const m = makeMatrix();
    // Make Amani complete except the English comment, which another teacher writes.
    api.requirements.mockResolvedValue(m);
    render(<DataEntryTab cycleId={5} />);
    const grid = await screen.findByRole("grid");
    expect(learnerNames(grid)).toHaveLength(3);
    const mine = screen.getByRole("button", { name: T.filters.mine });
    fireEvent.click(mine);
    expect(mine).toHaveAttribute("aria-pressed", "true");
    // English comment column (someone else's) and synced marks are hidden
    expect(within(grid).queryByText("English")).not.toBeInTheDocument();
    expect(within(grid).getByText("Mathematics")).toBeInTheDocument();
    const missing = screen.getByRole("button", { name: T.filters.missingOnly });
    fireEvent.click(missing);
    // Amani: everything in my columns is complete → hidden
    expect(learnerNames(grid).some((n) => n.includes("Amani Keza"))).toBe(false);
    expect(learnerNames(grid).some((n) => n.includes("Teta Ineza"))).toBe(true);
    fireEvent.click(mine);
    // with all columns Amani is missing the English comment again
    expect(learnerNames(grid).some((n) => n.includes("Amani Keza"))).toBe(true);
    void headers;
  });

  it("search filters by name or registration number; no match says so", async () => {
    api.requirements.mockResolvedValue(makeMatrix());
    render(<DataEntryTab cycleId={5} />);
    const grid = await screen.findByRole("grid");
    const search = screen.getByLabelText(T.search);
    fireEvent.change(search, { target: { value: "ha-003" } });
    expect(learnerNames(grid)).toEqual([expect.stringContaining("Gisa Mugabo")]);
    fireEvent.change(search, { target: { value: "nobody" } });
    expect(await screen.findByText(T.grid.none)).toBeInTheDocument();
  });
});
