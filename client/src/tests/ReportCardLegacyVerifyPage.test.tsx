import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const get = vi.fn();
vi.mock("axios", async (orig) => {
  const real = await orig<typeof import("axios")>();
  return { ...real, default: { ...real.default, create: () => ({ get: (url: string, cfg: unknown) => get(url, cfg) }) } };
});
vi.mock("../utils/axiosConfig", () => ({ API_BASE_URL: "http://api.test/api" }));
import ReportCardLegacyVerifyPage from "../pages/ReportCardLegacyVerifyPage";

const open = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/verify/report-card/:uuid" element={<ReportCardLegacyVerifyPage />} />
      </Routes>
    </MemoryRouter>,
  );

beforeEach(() => vi.clearAllMocks());

describe("report card QR page (Normal / TVET cards)", () => {
  it("says a preview is not approved yet, and names nobody", async () => {
    get.mockResolvedValue({ data: { success: true, verified: false, provisional: true, data: { term: "Term 2", academic_year: "2030-2031" } } });
    open("/verify/report-card/abc-123?v=1&tid=2");
    expect(await screen.findByText("Preview: not approved yet")).toBeInTheDocument();
    expect(screen.getByTestId("legacy-verify")).toHaveTextContent("Term 2 · 2030-2031");
    expect(get).toHaveBeenCalledWith("/public/verify/report-card/abc-123", { params: { v: "1", tid: "2" } });
  });

  it("shows an approved card, a withdrawn version and an unknown code", async () => {
    get.mockResolvedValue({ data: { verified: true, data: { student_name: "Avo Lindqvist", class_name: "Year 1 A", term: "Term 2", academic_year: "2030-2031", version: 2, issued_by: "Lakeview Technical School", approved_at: "2031-02-03T09:00:00.000Z" } } });
    const a = open("/verify/report-card/abc-123?v=2");
    expect(await screen.findByText("Valid")).toBeInTheDocument();
    expect(screen.getByTestId("legacy-verify")).toHaveTextContent("Lakeview Technical School");
    a.unmount();
    get.mockResolvedValue({ data: { verified: false, superseded: true, data: {} } });
    const b = open("/verify/report-card/abc-123?v=1");
    expect(await screen.findByText("Withdrawn version")).toBeInTheDocument();
    b.unmount();
    get.mockRejectedValue({ isAxiosError: true, response: { status: 404 } });
    open("/verify/report-card/nope");
    expect(await screen.findByText("Not found")).toBeInTheDocument();
  });
});
