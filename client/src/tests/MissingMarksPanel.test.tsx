import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import MissingMarksPanel from "../components/Common/MissingMarksPanel";

const items = [
  { key: "7", name: "Avo Lindqvist", detail: "avo@example.test", reason: "Has not taken the quiz" },
  { key: "9", name: "Bexley Okoro", detail: "bexley@example.test", reason: "Started, not finished" },
];

describe("MissingMarksPanel", () => {
  it("names the students with no mark, out of the class, and acts on one", () => {
    const onAction = vi.fn();
    render(<MissingMarksPanel items={items} total={10} actionLabel="Record marks" onAction={onAction} />);
    expect(screen.getByTestId("missing-marks-count")).toHaveTextContent("2");
    expect(screen.getByText("8 of 10 marked")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "80");
    expect(screen.getByTestId("missing-mark-9")).toHaveTextContent("Started, not finished");
    fireEvent.click(screen.getByTestId("missing-mark-act-7"));
    expect(onAction).toHaveBeenCalledWith(items[0]);
    // Folds away, and comes back.
    fireEvent.click(screen.getByTestId("missing-marks-toggle"));
    expect(screen.queryByTestId("missing-mark-7")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("missing-marks-toggle"));
    expect(screen.getByTestId("missing-mark-7")).toBeInTheDocument();
  });

  it("says so when everyone has a mark, shows a skeleton while loading, and a notice when the class is unknown", () => {
    const { rerender } = render(<MissingMarksPanel items={[]} total={10} actionLabel="Grade" onAction={() => undefined} />);
    expect(screen.getByTestId("missing-marks-none")).toHaveTextContent("Every student has a mark (10 of 10).");
    rerender(<MissingMarksPanel items={[]} total={null} loading actionLabel="Grade" onAction={() => undefined} />);
    expect(screen.getByTestId("missing-marks-skeleton")).toBeInTheDocument();
    rerender(<MissingMarksPanel items={[]} total={null} actionLabel="Grade" onAction={() => undefined} />);
    expect(screen.getByTestId("missing-marks-unavailable")).toBeInTheDocument();
  });

  it("hides the action for someone who cannot grade", () => {
    render(<MissingMarksPanel items={items} total={10} actionLabel="Grade" onAction={() => undefined} canAct={false} />);
    expect(screen.queryByTestId("missing-mark-act-7")).not.toBeInTheDocument();
  });
});
