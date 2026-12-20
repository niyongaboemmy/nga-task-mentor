import { useState, useEffect, useRef, useCallback } from "react";
import { useInRouterContext, useNavigate } from "react-router-dom";
import { ReportCardDocumentView } from "./ReportCardDocumentView";
import ngaLogo from "../../assets/branding/nga-logo-horizontal.png";
import { statusMeta } from "../../services/reportCardApi";
import { useSchoolInfo } from "../../tenancy/useSchool";
import { QRCodeSVG } from "qrcode.react";
import { currentIdentity } from "../../tenancy/storageKey";
import { X, ChevronLeft, ChevronRight, Download, Printer, Loader2, AlertCircle, RefreshCw, ZoomIn, ZoomOut, Maximize2 } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { toast } from "react-toastify";
import Tooltip from "../ui/Tooltip";
import AccessNotice, { accessNoticeText } from "./controls/AccessNotice";
import {
  ReportCardApiService,
  scoreToLetterGrade,
  canDownloadCard,
  isNotRanked,
  isReportCardAccessCode,
  readReportCardError,
  savePdfBlob,
  NOT_RANKED_TEXT,
  type ReportCardAccess,
  type ReportCardAccessCode,
  type ReportCardAudience,
  type ReportCardData,
  type ReportCardPreviewMeta,
  type PreviewSubject,
  type SubjectGrade,
} from "../../services/reportCardApi";

// ─── Constants ────────────────────────────────────────────────────────────────

const CATEGORY_LABELS: Record<string, { short: string; weight: number }> = {
  CW:  { short: "CW",  weight: 15 },
  HW:  { short: "HW",  weight: 10 },
  MD:  { short: "MD",  weight: 25 },
  EOT: { short: "EOT", weight: 50 },
};

const CATEGORY_ORDER = ["CW", "HW", "MD", "EOT"] as const;

// The provisional preview's header names the signed-in school (MIS branding,
// plan Appendix A.5); these are the fallback when it can't be read. Issued
// cards use the school's branding from the document (ReportCardDocumentView).
const SCHOOL_NAME = "New Generation Coding Academy";
const SCHOOL_MOTTO = "Rwanda's Tech Talent Engine";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface ReportCardPreviewProps {
  studentId: number;
  studentName: string;
  term?: string;
  academicYear?: string;
  /** Maps subject_id → display name. Falls back to "Subject #N". */
  subjectNames?: Record<number, string>;
  /** Called when the user closes the preview */
  onClose: () => void;
  /** Base URL for QR verification link */
  verificationBaseUrl?: string;
  /**
   * "provisional": what the card would show today, before it exists or every
   * mark is recorded (GET /report-cards/preview). Watermarked, no QR, no PDF.
   */
  mode?: "official" | "provisional";
  /**
   * Who is reading, when the opener knows (a student's own dashboard, a staff
   * page). Only used for the wording of a refusal; the server's answer wins.
   */
  audience?: ReportCardAudience;
  /** Step through a list of students without closing (the class page): position and neighbours. */
  pager?: { index: number; total: number; onPrev: () => void; onNext: () => void };
}

// ─── Small helpers ────────────────────────────────────────────────────────────

function gradeColor(score: number): string {
  if (score >= 90) return "#1e3a5f"; // navy blue
  if (score >= 75) return "#2563eb"; // blue
  if (score >= 60) return "#57606f"; // gray
  if (score >= 45) return "#ea580c"; // orange
  return "#111827";                  // near-black
}

function fmt(n: number): string {
  return n.toFixed(2);
}

// ─── Grade row ────────────────────────────────────────────────────────────────

function SubjectRow({
  grade,
  subjectName,
  index,
}: {
  grade: SubjectGrade;
  subjectName: string;
  index: number;
}) {
  const { letter, remark } = scoreToLetterGrade(grade.total_score);

  return (
    <tr
      style={{
        background: index % 2 === 0 ? "#f9fafb" : "#ffffff",
        borderBottom: "1px solid #e5e7eb",
      }}
    >
      <td style={tdStyle}>{subjectName}</td>
      {CATEGORY_ORDER.map((cat) => {
        const res = grade.categories[cat];
        return (
          <td key={cat} style={{ ...tdStyle, textAlign: "center" }}>
            {res ? fmt(res.scaled_score) : "—"}
          </td>
        );
      })}
      <td
        style={{
          ...tdStyle,
          textAlign: "center",
          fontWeight: 700,
          color: gradeColor(grade.total_score),
        }}
      >
        {fmt(grade.total_score)}
      </td>
      <td
        style={{
          ...tdStyle,
          textAlign: "center",
          fontWeight: 700,
          color: gradeColor(grade.total_score),
        }}
      >
        {letter}
      </td>
      <td style={{ ...tdStyle, textAlign: "center", color: "#6b7280", fontSize: 12 }}>
        {remark}
      </td>
    </tr>
  );
}

/** A subject on the provisional card: recorded marks only, pending ones flagged. */
function ProvisionalSubjectRow({
  subject,
  grade,
  index,
}: {
  subject: PreviewSubject;
  grade: SubjectGrade | undefined;
  index: number;
}) {
  const running = subject.running_percentage;
  const letter = running != null ? scoreToLetterGrade(running).letter : "—";
  return (
    <tr style={{ background: index % 2 === 0 ? "#f9fafb" : "#ffffff", borderBottom: "1px solid #e5e7eb" }}>
      <td style={tdStyle}>
        {subject.name}
        {subject.source === "suggested" && (
          <div style={{ fontSize: 10, color: "#b45309" }}>Not mapped yet: recorded marks placed by type</div>
        )}
        {subject.source === "none" && <div style={{ fontSize: 10, color: "#9ca3af" }}>No assessments mapped yet</div>}
      </td>
      {CATEGORY_ORDER.map((cat) => {
        const res = grade?.categories[cat];
        const c = subject.categories[cat];
        const pendingHere = c ? c.expected - c.recorded : 0;
        return (
          <td key={cat} style={{ ...tdStyle, textAlign: "center" }}>
            {res ? fmt(res.scaled_score) : c ? <span style={{ color: "#b45309", fontStyle: "italic", fontSize: 11 }}>pending</span> : "—"}
            {res && pendingHere > 0 && (
              <div style={{ fontSize: 9, color: "#b45309" }}>
                {c!.recorded}/{c!.expected} in
              </div>
            )}
          </td>
        );
      })}
      <td style={{ ...tdStyle, textAlign: "center", fontWeight: 700 }}>
        {subject.total_so_far != null ? fmt(subject.total_so_far) : "—"}
        {subject.total_so_far != null && subject.weight_covered < 100 && (
          <div style={{ fontSize: 9, color: "#6b7280", fontWeight: 400 }}>of {subject.weight_covered}</div>
        )}
      </td>
      <td style={{ ...tdStyle, textAlign: "center", fontWeight: 700, color: running != null ? gradeColor(running) : "#9ca3af" }}>
        {running != null ? `${running.toFixed(1)}%` : "—"}
      </td>
      <td style={{ ...tdStyle, textAlign: "center", fontWeight: 700, color: running != null ? gradeColor(running) : "#9ca3af" }}>{letter}</td>
      <td style={{ ...tdStyle, textAlign: "center", fontSize: 12, color: subject.recorded < subject.expected ? "#b45309" : "#374151" }}>
        {subject.expected ? `${subject.recorded}/${subject.expected}` : "—"}
      </td>
    </tr>
  );
}

// ─── CSS-in-JS style constants ────────────────────────────────────────────────

const thStyle: React.CSSProperties = {
  padding: "8px 10px",
  borderBottom: "2px solid #1e3a5f",
  fontSize: 12,
  fontWeight: 700,
  textAlign: "center",
  whiteSpace: "nowrap",
  color: "#1e3a5f",
  background: "#e8f0fe",
};

const tdStyle: React.CSSProperties = {
  padding: "7px 10px",
  fontSize: 13,
  verticalAlign: "middle",
};

const attrThStyle: React.CSSProperties = {
  padding: "8px 10px",
  borderBottom: "2px solid #1e3a5f",
  fontSize: 12,
  fontWeight: 700,
  color: "#1e3a5f",
  background: "#e8f0fe",
  textAlign: "center",
  whiteSpace: "nowrap",
};

const RATING_DOT: Record<string, string> = {
  Excellent:  "#1e3a5f",
  "Very good": "#2563eb",
  Good:        "#ea580c",
};

// ─── Loading skeleton (mimics the A4 document structure) ─────────────────────

function SkeletonBlock({
  w = "100%",
  h = 12,
  rounded = 4,
  mb = 0,
}: {
  w?: string | number;
  h?: number;
  rounded?: number;
  mb?: number;
}) {
  return (
    <div
      className="rc-skeleton"
      style={{
        width: w,
        height: h,
        borderRadius: rounded,
        background: "#e2e8f0",
        marginBottom: mb,
        flexShrink: 0,
      }}
    />
  );
}

function ReportCardSkeleton() {
  return (
    <div
      style={{
        width: 794,
        minHeight: 1123,
        background: "#fff",
        padding: "40px 44px",
        boxSizing: "border-box" as const,
        borderRadius: 4,
        border: "1px solid #334155",
      }}
    >
      {/* Header bar */}
      <div style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 24 }}>
        <SkeletonBlock w={72} h={72} rounded={36} />
        <div style={{ flex: 1 }}>
          <SkeletonBlock h={22} w="60%" mb={8} />
          <SkeletonBlock h={12} w="40%" mb={8} />
          <SkeletonBlock h={20} w="30%" rounded={20} />
        </div>
        <SkeletonBlock w={100} h={60} rounded={10} />
      </div>

      {/* Student info bar */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "1fr 1fr 1fr",
          gap: 12,
          marginBottom: 24,
          padding: "12px 16px",
          background: "#f8fafc",
          borderRadius: 8,
        }}
      >
        {[0, 1, 2].map((i) => (
          <div key={i}>
            <SkeletonBlock h={10} w="50%" mb={6} />
            <SkeletonBlock h={16} w="80%" />
          </div>
        ))}
      </div>

      {/* Section title */}
      <SkeletonBlock h={16} w="30%" mb={12} />

      {/* Grade table */}
      <div style={{ border: "1px solid #e2e8f0", borderRadius: 8, overflow: "hidden", marginBottom: 24 }}>
        {/* Header row */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "2fr 1fr 1fr 1fr 1fr 1fr 1fr 1fr",
            gap: 8,
            padding: "10px 12px",
            background: "#e8f0fe",
          }}
        >
          {Array.from({ length: 8 }).map((_, i) => (
            <SkeletonBlock key={i} h={12} />
          ))}
        </div>

        {/* Data rows */}
        {Array.from({ length: 4 }).map((_, row) => (
          <div
            key={row}
            style={{
              display: "grid",
              gridTemplateColumns: "2fr 1fr 1fr 1fr 1fr 1fr 1fr 1fr",
              gap: 8,
              padding: "10px 12px",
              background: row % 2 === 0 ? "#f9fafb" : "#fff",
              borderTop: "1px solid #f1f5f9",
            }}
          >
            {Array.from({ length: 8 }).map((_, col) => (
              <SkeletonBlock key={col} h={12} w={col === 0 ? "80%" : "60%"} />
            ))}
          </div>
        ))}
      </div>

      {/* Two-column: attributes + attendance */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 24, marginBottom: 24 }}>
        <div>
          <SkeletonBlock h={16} w="40%" mb={12} />
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}>
              <SkeletonBlock w="45%" h={12} />
              <SkeletonBlock w="25%" h={12} />
            </div>
          ))}
        </div>
        <div style={{ minWidth: 160 }}>
          <SkeletonBlock h={16} w="60%" mb={12} />
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 12, marginBottom: 8 }}>
              <SkeletonBlock w={80} h={12} />
              <SkeletonBlock w={40} h={12} />
            </div>
          ))}
        </div>
      </div>

      {/* Comment block */}
      <SkeletonBlock h={16} w="35%" mb={10} />
      <SkeletonBlock h={48} rounded={8} mb={24} />

      {/* Footer */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr auto", gap: 24, paddingTop: 20, borderTop: "2px solid #e2e8f0" }}>
        <SkeletonBlock h={40} />
        <SkeletonBlock h={40} />
        <SkeletonBlock w={88} h={88} rounded={4} />
      </div>
    </div>
  );
}

// ─── The printable document ───────────────────────────────────────────────────

function ReportCardDocument({
  data,
  studentName,
  subjectNames,
  verificationUrl,
  preview,
}: {
  data: ReportCardData;
  studentName: string;
  subjectNames: Record<number, string>;
  verificationUrl: string;
  preview?: ReportCardPreviewMeta;
}) {
  const rc = data.report_card;
  const att = rc.attendance;
  const { school } = useSchoolInfo();
  const schoolName = school?.name || SCHOOL_NAME;
  // The motto and bundled logo belong to the default school only.
  const isDefaultSchool = schoolName === SCHOOL_NAME;
  const schoolLogo = school?.logoUrl || (isDefaultSchool ? ngaLogo : null);

  const averageScore =
    data.grades.length > 0
      ? parseFloat(
          (data.grades.reduce((s, g) => s + g.total_score, 0) / data.grades.length).toFixed(2),
        )
      : 0;

  const { letter: avgLetter, remark: avgRemark } = scoreToLetterGrade(averageScore);

  return (
    <div
      id="report-card-document"
      style={{
        width: 794,        // A4 width in px @ 96dpi
        minHeight: 1123,   // A4 height
        background: "#ffffff",
        fontFamily: "'Inter', 'Segoe UI', Arial, sans-serif",
        color: "#111827",
        padding: "40px 44px",
        boxSizing: "border-box",
        position: "relative",
      }}
    >
      {/* ── School Header ── */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          borderBottom: "3px solid #1e3a5f",
          paddingBottom: 20,
          marginBottom: 20,
        }}
      >
        {schoolLogo ? (
          <img src={schoolLogo} alt={schoolName} style={{ height: 64, width: "auto", flexShrink: 0 }} />
        ) : (
          <div style={{ width: 64, flexShrink: 0 }} />
        )}

        <div style={{ flex: 1, textAlign: "center", padding: "0 16px" }}>
          <div
            style={{ fontSize: 22, fontWeight: 900, color: "#1e3a5f", letterSpacing: "0.02em" }}
          >
            {schoolName}
          </div>
          {isDefaultSchool && (
            <div style={{ fontSize: 12, color: "#6b7280", marginTop: 2, letterSpacing: "0.04em" }}>
              {SCHOOL_MOTTO}
            </div>
          )}
          <div
            style={{
              marginTop: 6,
              display: "inline-block",
              background: "#1e3a5f",
              color: "#fff",
              fontSize: 11,
              fontWeight: 700,
              padding: "3px 16px",
              borderRadius: 20,
              letterSpacing: "0.06em",
            }}
          >
            ACADEMIC REPORT CARD
          </div>
        </div>

        {/* Term badge */}
        <div style={{ textAlign: "right", flexShrink: 0 }}>
          <div
            style={{
              border: "2px solid #1e3a5f",
              borderRadius: 10,
              padding: "8px 14px",
              fontSize: 12,
              lineHeight: 1.6,
              color: "#1e3a5f",
            }}
          >
            <div>
              <strong>Term:</strong> {rc.term}
            </div>
            <div>
              <strong>Year:</strong> {rc.academic_year}
            </div>
          </div>
        </div>
      </div>

      {/* ── Student Info Bar ── */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "1fr 1fr 1fr",
          gap: 12,
          marginBottom: 24,
          padding: "12px 16px",
          background: "#f0f4ff",
          borderRadius: 8,
          border: "1px solid #c7d7fd",
        }}
      >
        <InfoField label="Student Name" value={studentName} />
        <InfoField label="Student ID" value={String(rc.student_id)} />
        <InfoField label="Academic Year" value={rc.academic_year} />
      </div>

      {preview && (
        <>
          <div
            aria-hidden
            style={{
              position: "absolute",
              top: 420,
              left: 0,
              right: 0,
              textAlign: "center",
              fontSize: 110,
              fontWeight: 900,
              color: "rgba(180, 83, 9, 0.07)",
              transform: "rotate(-24deg)",
              pointerEvents: "none",
              letterSpacing: "0.08em",
            }}
          >
            PROVISIONAL
          </div>
          <div
            role="note"
            style={{
              border: "1px solid #fcd34d",
              background: "#fffbeb",
              color: "#92400e",
              borderRadius: 8,
              padding: "10px 14px",
              fontSize: 12,
              marginBottom: 18,
              lineHeight: 1.5,
            }}
          >
            <strong>Provisional preview, not an official report.</strong>{" "}
            {preview.overall.expected > 0
              ? `${preview.overall.recorded} of ${preview.overall.expected} mapped marks recorded (${preview.overall.completeness ?? 0}%). `
              : "No assessments are mapped to the report card yet. "}
            Totals count only the marks recorded so far; "Current %" rescales them to 100.
            {!preview.card_exists && " The card itself hasn't been started."}
          </div>
        </>
      )}

      {/* ── Grades Table ── */}
      <SectionTitle>Academic Performance</SectionTitle>
      <table style={{ width: "100%", borderCollapse: "collapse", marginBottom: 24 }}>
        <thead>
          <tr style={{ background: "#e8f0fe" }}>
            <th style={{ ...thStyle, textAlign: "left", minWidth: 120 }}>Subject</th>
            {CATEGORY_ORDER.map((cat) => (
              <th key={cat} style={thStyle}>
                {cat}
                <br />
                <span style={{ fontSize: 10, fontWeight: 400, color: "#4b5563" }}>
                  /{CATEGORY_LABELS[cat].weight}
                </span>
              </th>
            ))}
            {preview ? (
              <>
                <th style={thStyle}>Total<br /><span style={{ fontSize: 10, fontWeight: 400 }}>so far</span></th>
                <th style={thStyle}>Current<br /><span style={{ fontSize: 10, fontWeight: 400 }}>%</span></th>
                <th style={thStyle}>Grade</th>
                <th style={thStyle}>Marks<br /><span style={{ fontSize: 10, fontWeight: 400 }}>in</span></th>
              </>
            ) : (
              <>
                <th style={thStyle}>Total<br /><span style={{ fontSize: 10, fontWeight: 400 }}>/100</span></th>
                <th style={thStyle}>Grade</th>
                <th style={thStyle}>Remark</th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {preview && preview.subjects.map((sub, i) => (
            <ProvisionalSubjectRow
              key={sub.subject_id}
              subject={sub}
              grade={data.grades.find((g) => g.subject_id === sub.subject_id)}
              index={i}
            />
          ))}
          {!preview && data.grades.map((g, i) => (
            <SubjectRow
              key={g.subject_id}
              grade={g}
              subjectName={subjectNames[g.subject_id] ?? `Subject #${g.subject_id}`}
              index={i}
            />
          ))}
          {(preview ? preview.subjects.length === 0 : data.grades.length === 0) && (
            <tr>
              <td
                colSpan={preview ? 9 : 8}
                style={{
                  ...tdStyle,
                  textAlign: "center",
                  color: "#9ca3af",
                  padding: "24px",
                  fontStyle: "italic",
                }}
              >
                No grade data available for this term.
              </td>
            </tr>
          )}
        </tbody>
        {preview && preview.overall.subjects_with_marks > 0 && (
          <tfoot>
            <tr style={{ background: "#1e3a5f", color: "#fff", fontWeight: 700 }}>
              <td style={{ ...tdStyle, color: "#fff", fontWeight: 700 }}>Average so far</td>
              {CATEGORY_ORDER.map((cat) => (
                <td key={cat} style={{ ...tdStyle, textAlign: "center", color: "#d1d5db" }}>—</td>
              ))}
              <td style={{ ...tdStyle, textAlign: "center", color: "#fcd34d" }}>
                {preview.overall.average_so_far != null ? fmt(preview.overall.average_so_far) : "—"}
              </td>
              <td style={{ ...tdStyle, textAlign: "center", color: "#fcd34d", fontSize: 15 }}>
                {preview.overall.running_average != null ? `${preview.overall.running_average.toFixed(1)}%` : "—"}
              </td>
              <td style={{ ...tdStyle, textAlign: "center", color: "#fcd34d", fontSize: 15 }}>
                {preview.overall.running_average != null ? scoreToLetterGrade(preview.overall.running_average).letter : "—"}
              </td>
              <td style={{ ...tdStyle, textAlign: "center", color: "#93c5fd", fontSize: 12 }}>
                {preview.overall.recorded}/{preview.overall.expected}
              </td>
            </tr>
          </tfoot>
        )}
        {!preview && data.grades.length > 0 && (
          <tfoot>
            <tr
              style={{
                background: "#1e3a5f",
                color: "#fff",
                fontWeight: 700,
              }}
            >
              <td style={{ ...tdStyle, color: "#fff", fontWeight: 700 }}>Overall Average</td>
              {CATEGORY_ORDER.map((cat) => (
                <td key={cat} style={{ ...tdStyle, textAlign: "center", color: "#d1d5db" }}>
                  —
                </td>
              ))}
              <td style={{ ...tdStyle, textAlign: "center", color: "#fcd34d", fontSize: 15 }}>
                {fmt(averageScore)}
              </td>
              <td style={{ ...tdStyle, textAlign: "center", color: "#fcd34d", fontSize: 15 }}>
                {avgLetter}
              </td>
              <td style={{ ...tdStyle, textAlign: "center", color: "#93c5fd", fontSize: 12 }}>
                {avgRemark}
              </td>
            </tr>
          </tfoot>
        )}
      </table>

      {/* ── Two-column: Attributes + Attendance ── */}
      <div
        style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 24, marginBottom: 24 }}
      >
        {/* General Attributes */}
        <div>
          <SectionTitle>General Conduct & Attributes</SectionTitle>
          {data.attributes.length === 0 ? (
            <p style={{ color: "#9ca3af", fontStyle: "italic", fontSize: 13, marginTop: 8 }}>
              No attributes recorded.
            </p>
          ) : (
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  <th style={{ ...attrThStyle, textAlign: "left" }}>Attribute</th>
                  <th style={attrThStyle}>Rating</th>
                </tr>
              </thead>
              <tbody>
                {data.attributes.map((attr, i) => (
                  <tr
                    key={attr.attribute_name}
                    style={{
                      background: i % 2 === 0 ? "#f9fafb" : "#fff",
                      borderBottom: "1px solid #e5e7eb",
                    }}
                  >
                    <td style={tdStyle}>{attr.attribute_name}</td>
                    <td style={{ ...tdStyle, textAlign: "center" }}>
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                          fontSize: 12,
                          fontWeight: 600,
                          color: RATING_DOT[attr.rating] ?? "#374151",
                        }}
                      >
                        <span
                          style={{
                            width: 8,
                            height: 8,
                            borderRadius: "50%",
                            background: RATING_DOT[attr.rating] ?? "#9ca3af",
                            display: "inline-block",
                          }}
                        />
                        {attr.rating}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Attendance Status — a single term-level status (Present/Absent/Late),
            not a day tally, so no "Total"/"Rate" row is shown (those would
            always read 1 / 100% and imply day-count tracking this form doesn't do). */}
        <div style={{ minWidth: 160 }}>
          <SectionTitle>Attendance Status (Term)</SectionTitle>
          <table
            style={{
              borderCollapse: "collapse",
              border: "1px solid #e5e7eb",
              borderRadius: 8,
              overflow: "hidden",
              width: "100%",
            }}
          >
            {(
              [
                ["Present", att.present, "#2563eb"],
                ["Absent",  att.absent,  "#111827"],
                ["Late",    att.late,    "#ea580c"],
              ] as [string, number, string][]
            ).map(([label, val, color], i) => (
              <tr
                key={label}
                style={{
                  background: i % 2 === 0 ? "#f9fafb" : "#fff",
                  borderBottom: "1px solid #e5e7eb",
                }}
              >
                <td
                  style={{
                    padding: "7px 12px",
                    fontSize: 12,
                    color: "#374151",
                  }}
                >
                  {label}
                </td>
                <td
                  style={{
                    padding: "7px 12px",
                    fontSize: 13,
                    fontWeight: 700,
                    color: val ? color : "#d1d5db",
                    textAlign: "center",
                  }}
                >
                  {val ? "✓" : "—"}
                </td>
              </tr>
            ))}
          </table>
        </div>
      </div>

      {/* ── Teacher Comment ── */}
      <SectionTitle>Class Teacher's Comment</SectionTitle>
      <div
        style={{
          border: "1px solid #e5e7eb",
          borderLeft: "4px solid #1e3a5f",
          borderRadius: "0 8px 8px 0",
          padding: "12px 16px",
          minHeight: 48,
          marginBottom: 24,
          background: "#f9fafb",
          fontSize: 13,
          color: rc.class_teacher_comment ? "#111827" : "#9ca3af",
          fontStyle: rc.class_teacher_comment ? "normal" : "italic",
        }}
      >
        {rc.class_teacher_comment ?? "No comment provided."}
      </div>

      {/* ── Grade Key ── */}
      <div
        style={{
          display: "flex",
          gap: 6,
          flexWrap: "wrap",
          marginBottom: 28,
          fontSize: 11,
          color: "#4b5563",
        }}
      >
        {(
          [
            ["A – Distinction", "≥90%", "#1e3a5f"],
            ["B – Merit",       "75–89%", "#2563eb"],
            ["C – Credit",      "60–74%", "#57606f"],
            ["D – Pass",        "45–59%", "#ea580c"],
            ["F – Fail",        "<45%",   "#111827"],
          ] as [string, string, string][]
        ).map(([label, range, color]) => (
          <span
            key={label}
            style={{
              padding: "3px 10px",
              borderRadius: 20,
              border: `1px solid ${color}`,
              color,
              fontWeight: 600,
              fontSize: 10,
            }}
          >
            {label} ({range})
          </span>
        ))}
      </div>

      {/* ── Footer: signatures + QR ── */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "1fr 1fr auto",
          gap: 24,
          alignItems: "flex-end",
          borderTop: "2px solid #e5e7eb",
          paddingTop: 20,
          marginTop: "auto",
        }}
      >
        <SignatureLine label="Class Teacher" />
        <SignatureLine label="Head Teacher / Principal" />

        {preview ? (
          <div style={{ textAlign: "center", width: 100, fontSize: 10, color: "#b45309", border: "1px dashed #fcd34d", borderRadius: 6, padding: "10px 6px" }}>
            Provisional: not verifiable
          </div>
        ) : (
        <div style={{ textAlign: "center" }}>
          <QRCodeSVG
            value={verificationUrl}
            size={88}
            level="M"
            bgColor="#ffffff"
            fgColor="#1e3a5f"
          />
          <div
            style={{
              fontSize: 9,
              color: "#6b7280",
              marginTop: 4,
              maxWidth: 100,
              wordBreak: "break-all",
            }}
          >
            Scan to verify
          </div>
          <div style={{ fontSize: 9, color: "#9ca3af", marginTop: 2 }}>
            UUID: {rc.uuid.slice(0, 8)}…
          </div>
        </div>
        )}
      </div>

      {/* Watermark stripe */}
      <div
        style={{
          position: "absolute",
          bottom: 0,
          left: 0,
          right: 0,
          height: 6,
          background: "linear-gradient(90deg,#1e3a5f,#2563eb,#1e3a5f)",
          borderRadius: "0 0 4px 4px",
        }}
      />
    </div>
  );
}

// ─── Small layout helpers ─────────────────────────────────────────────────────

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        fontSize: 13,
        fontWeight: 700,
        color: "#1e3a5f",
        textTransform: "uppercase" as const,
        letterSpacing: "0.05em",
        borderBottom: "2px solid #1e3a5f",
        paddingBottom: 4,
        marginBottom: 10,
      }}
    >
      {children}
    </div>
  );
}

function InfoField({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div style={{ fontSize: 10, color: "#6b7280", fontWeight: 600, textTransform: "uppercase" as const, letterSpacing: "0.05em" }}>
        {label}
      </div>
      <div style={{ fontSize: 14, fontWeight: 700, color: "#111827", marginTop: 2 }}>
        {value}
      </div>
    </div>
  );
}

function SignatureLine({ label }: { label: string }) {
  return (
    <div>
      <div
        style={{
          borderBottom: "1px solid #374151",
          marginBottom: 6,
          height: 36,
        }}
      />
      <div style={{ fontSize: 11, color: "#6b7280", textAlign: "center" }}>{label}</div>
    </div>
  );
}

// ─── Shell modal with fetch / download logic ──────────────────────────────────

const A4_PX = 794; // A4 width at 96dpi

function calcAutoZoom(): number {
  const vw = window.innerWidth;
  if (vw < 480)  return Math.max(0.38, (vw - 32) / A4_PX);
  if (vw < 768)  return Math.max(0.5,  (vw - 48) / A4_PX);
  if (vw < 1024) return Math.max(0.65, (vw - 80) / A4_PX);
  return 1.0;
}

/** The document with in-app links: the guidance closes the preview and navigates. */
function RoutedDocument(props: React.ComponentProps<typeof ReportCardDocumentView> & { onClose?: () => void }) {
  const navigate = useNavigate();
  const { onClose, ...rest } = props;
  return (
    <ReportCardDocumentView
      {...rest}
      onOpen={(url) => {
        onClose?.();
        navigate(url);
      }}
    />
  );
}

export default function ReportCardPreview({
  studentId,
  studentName,
  term,
  academicYear,
  subjectNames = {},
  onClose,
  verificationBaseUrl = window.location.origin,
  mode = "official",
  audience: viewer,
  pager,
}: ReportCardPreviewProps) {
  const provisional = mode === "provisional";
  const inRouter = useInRouterContext();
  const [data, setData]       = useState<ReportCardData | null>(null);
  const [previewMeta, setPreviewMeta] = useState<ReportCardPreviewMeta | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState<string | null>(null);
  // The card is closed to this reader (not published, not released, on hold).
  const [refusal, setRefusal] = useState<ReportCardAccessCode | null>(null);
  // A download / print refusal learnt from a failed PDF call.
  const [learnt, setLearnt]   = useState<ReportCardAccess | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [printMode, setPrintMode]     = useState(false);
  const [zoom, setZoom]               = useState(() => calcAutoZoom());
  const printFrameRef = useRef<HTMLIFrameElement | null>(null);

  const stepZoom = (delta: number) =>
    setZoom((z) => Math.min(1.5, Math.max(0.3, parseFloat((z + delta).toFixed(2)))));

  const resetZoom = () => setZoom(calcAutoZoom());

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    setRefusal(null);
    try {
      if (provisional) {
        const res = await ReportCardApiService.getReportCardPreview(studentId, { term, academic_year: academicYear });
        const rc = res.data.report_card;
        setPreviewMeta(res.data.preview);
        setData({
          ...res.data,
          report_card: { ...rc, id: rc.id ?? 0, uuid: rc.uuid ?? "", status: rc.status ?? "draft" },
        });
        return;
      }
      const res = await ReportCardApiService.getStudentReportCard(studentId, {
        term,
        academic_year: academicYear,
        guide: "1",
      });
      if (res.success) {
        setData(res.data);
      } else {
        setError("Report card not found for the selected term.");
      }
    } catch (e) {
      const err = provisional ? null : await readReportCardError(e);
      const closed = isReportCardAccessCode(err?.code) && (err.code === "NOT_PUBLISHED" || err.code === "AUDIENCE_OFF" || err.code === "VIEW_HELD");
      if (err && closed) {
        setData(null);
        setRefusal(err.code as ReportCardAccessCode);
      } else if (err?.status === 404 && (viewer === "student" || viewer === "parent")) {
        // No card for the term: to a student or parent, the same as "not published yet".
        setData(null);
        setRefusal("NOT_PUBLISHED");
      } else {
        setError(provisional ? "Failed to build the provisional report card. Please try again." : "Failed to load report card. Please try again.");
      }
    } finally {
      setLoading(false);
    }
  }, [studentId, term, academicYear, provisional, viewer]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Arrow keys step through the list (not while typing in a field).
  useEffect(() => {
    if (!pager || pager.total < 2) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable=true]")) return;
      if (e.key === "ArrowLeft") pager.onPrev();
      else if (e.key === "ArrowRight") pager.onNext();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pager]);

  // What the reader may do: the server's answer, or what a refused PDF call taught us.
  const access: ReportCardAccess | null = provisional ? null : learnt ?? data?.access ?? null;
  const audience: ReportCardAudience | undefined = access?.audience ?? viewer;
  const outputBlocked = !canDownloadCard(access);
  const blockedCode: ReportCardAccessCode = access?.download_code ?? "DOWNLOAD_OFF";
  const blockedReason = outputBlocked ? accessNoticeText(blockedCode, audience) : "";
  const notRanked = !provisional && isNotRanked(data?.document);

  const handleDownloadPdf = async () => {
    if (!data || outputBlocked) return;
    setDownloading(true);
    try {
      const blob = await ReportCardApiService.generatePdf(data.report_card.id);
      const issued = data.report_card.status === "approved" || data.report_card.status === "published";
      await savePdfBlob(
        blob,
        `ReportCard-${studentName.replace(/\s+/g, "_")}-${data.report_card.term}-${data.report_card.academic_year}${issued ? `-v${data.report_card.version ?? 1}` : "-PROVISIONAL"}.pdf`,
      );
      toast.success("Report card PDF downloaded.");
    } catch (e) {
      // A refusal arrives as a blob: say what the server said and save nothing.
      const err = await readReportCardError(e);
      toast.error(err.message ?? "PDF download failed. Please try again.");
      if (isReportCardAccessCode(err.code)) {
        setLearnt({ audience: audience ?? "student", can_download: false, download_code: err.code, download_message: err.message });
      }
    } finally {
      setDownloading(false);
    }
  };

  const handleBrowserPrint = () => {
    if (outputBlocked) {
      toast.error(blockedReason);
      return;
    }
    setPrintMode(true);
    requestAnimationFrame(() => {
      window.print();
      setPrintMode(false);
    });
  };

  const verifyTid = currentIdentity()?.tid ?? null;
  const verificationUrl = data
    ? `${verificationBaseUrl}/verify/report-card/${data.report_card.uuid}?${new URLSearchParams({
        ...(data.report_card.version ? { v: String(data.report_card.version) } : {}),
        // The public page reads one school's cards: say which (school 1 is the default).
        ...(verifyTid && verifyTid !== 1 ? { tid: String(verifyTid) } : {}),
      }).toString()}`
    : verificationBaseUrl;

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-50 flex flex-col"
        data-report-card-overlay="true"
        style={{ background: "rgba(0,0,0,0.8)", backdropFilter: "blur(6px)" }}
      >
        {/* ── Toolbar ── */}
        {!printMode && (
          <div
            data-toolbar="true"
            className="flex items-center justify-between gap-3 px-3 sm:px-5 py-2.5 flex-shrink-0 flex-wrap"
            style={{ background: "#0f172a", borderBottom: "1px solid #1e293b" }}
          >
            {/* Left: title */}
            <div className="flex items-center gap-2 min-w-0">
              {pager && pager.total > 1 && (
                <span className="flex items-center gap-1" data-testid="preview-pager">
                  <button type="button" onClick={pager.onPrev} aria-label="Previous student" className="p-1.5 rounded-full bg-slate-700 hover:bg-slate-600 text-white transition-colors">
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="text-[11px] font-semibold text-slate-300 tabular-nums min-w-[52px] text-center">
                    {pager.index + 1} of {pager.total}
                  </span>
                  <button type="button" onClick={pager.onNext} aria-label="Next student" className="p-1.5 rounded-full bg-slate-700 hover:bg-slate-600 text-white transition-colors">
                    <ChevronRight className="w-4 h-4" />
                  </button>
                  <span className="ml-1 max-w-[150px] truncate text-xs font-semibold text-white sm:max-w-[240px]" data-testid="preview-pager-name">
                    {studentName}
                  </span>
                </span>
              )}
              <span className="text-white font-semibold text-sm hidden xs:inline">{provisional ? "Provisional Report Card" : "Report Card"}</span>
              {provisional && (
                <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[11px] font-semibold">Not final</span>
              )}
              {!provisional && data && (
                <span
                  className="px-2 py-0.5 rounded-full bg-white/10 text-slate-200 text-[11px] font-semibold"
                  title={statusMeta(data.report_card.status).hint}
                  data-testid="preview-status"
                >
                  {statusMeta(data.report_card.status).label}
                  {data.report_card.version ? ` · v${data.report_card.version}` : ""}
                </span>
              )}
              {data && (
                <span className="text-xs text-slate-400 truncate max-w-[160px] sm:max-w-none">
                  {pager ? null : <span className="hidden sm:inline">{studentName} · </span>}
                  {data.report_card.term} · {data.report_card.academic_year}
                </span>
              )}
            </div>

            {/* Center: zoom controls */}
            <div className="flex items-center gap-1 bg-slate-800 rounded-xl px-1 py-1">
              <Tooltip label="Zoom out">
                <button
                  onClick={() => stepZoom(-0.1)}
                  disabled={zoom <= 0.3}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-700 disabled:opacity-30 transition-colors"
                  aria-label="Zoom out"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
              </Tooltip>
              <span className="text-[11px] font-semibold text-slate-300 min-w-[36px] text-center tabular-nums">
                {Math.round(zoom * 100)}%
              </span>
              <Tooltip label="Zoom in">
                <button
                  onClick={() => stepZoom(0.1)}
                  disabled={zoom >= 1.5}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-700 disabled:opacity-30 transition-colors"
                  aria-label="Zoom in"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </Tooltip>
              <Tooltip label="Reset zoom">
                <button
                  onClick={resetZoom}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-700 transition-colors"
                  aria-label="Reset zoom"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
              </Tooltip>
            </div>

            {/* Right: actions */}
            <div className="flex items-center gap-1.5">
              {/* aria-disabled, not disabled: the button stays focusable so the reason can be read. */}
              <Tooltip label={blockedReason} disabled={!outputBlocked} side="bottom">
                <button
                  type="button"
                  onClick={handleBrowserPrint}
                  disabled={!data}
                  aria-disabled={outputBlocked || !data}
                  data-track="tm.report_card.print"
                  data-testid="preview-print"
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-slate-700 hover:bg-slate-600 text-white text-xs font-medium transition-colors disabled:opacity-40 ${outputBlocked ? "opacity-40 cursor-not-allowed hover:bg-slate-700" : ""}`}
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Print</span>
                </button>
              </Tooltip>

              {!provisional && (
              <Tooltip label={blockedReason} disabled={!outputBlocked} side="bottom">
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  disabled={!data || downloading}
                  aria-disabled={outputBlocked || !data || downloading}
                  data-track="tm.report_card.download_pdf"
                  data-testid="preview-download"
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white transition-colors disabled:opacity-40 ${outputBlocked ? "opacity-40 cursor-not-allowed hover:bg-blue-600" : ""}`}
                >
                  {downloading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span className="hidden sm:inline">{downloading ? "Generating…" : "Download PDF"}</span>
                </button>
              </Tooltip>
              )}

              <Tooltip label="Close preview">
                <button
                  onClick={onClose}
                  className="p-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-white transition-colors"
                  aria-label="Close preview"
                >
                  <X className="w-4 h-4" />
                </button>
              </Tooltip>
            </div>
          </div>
        )}

        {/* ── What the reader should know about this card (never printed) ── */}
        {!printMode && data && !loading && (outputBlocked || notRanked) && (
          <div
            data-toolbar="true"
            className="flex flex-wrap items-center gap-x-5 gap-y-1 px-3 sm:px-5 py-2 flex-shrink-0"
            style={{ background: "#0f172a", borderBottom: "1px solid #1e293b" }}
          >
            {outputBlocked && <AccessNotice variant="bar" code={blockedCode} audience={audience} />}
            {notRanked && (
              <p role="note" className="text-xs text-amber-200" data-testid="not-ranked">
                {NOT_RANKED_TEXT}
              </p>
            )}
          </div>
        )}

        {/* ── Scrollable content area ── */}
        <div
          data-scroll-area="true"
          className="flex-1 overflow-auto flex justify-center py-6 px-4"
          style={{ background: "#1e293b" }}
        >
          {loading && <ReportCardSkeleton />}

          {refusal && !loading && (
            <div className="my-16 w-full max-w-md self-start">
              <AccessNotice code={refusal} audience={audience}>
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex min-h-[40px] items-center rounded-full bg-blue-600 px-5 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  Close
                </button>
              </AccessNotice>
            </div>
          )}

          {error && !loading && (
            <div className="flex flex-col items-center justify-center gap-4 text-white/70 my-20">
              <AlertCircle className="w-10 h-10 text-orange-400" />
              <p className="text-sm text-orange-300 text-center">{error}</p>
              <button
                onClick={fetchData}
                className="flex items-center gap-2 px-4 py-2 rounded-full bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium transition-colors"
              >
                <RefreshCw className="w-4 h-4" />
                Retry
              </button>
            </div>
          )}

          {data && !loading && (
            <div
              style={{
                transform: `scale(${zoom})`,
                transformOrigin: "top center",
                marginBottom: zoom < 1 ? `${(zoom - 1) * 1123}px` : 0,
              }}
            >
              <div
                style={{
                  border: "1px solid #334155",
                  borderRadius: 4,
                  overflow: "hidden",
                }}
              >
                {!provisional && data.document ? (
                  inRouter ? (
                    <RoutedDocument doc={data.document} verificationUrl={verificationUrl} unmapped={data.unmapped} onClose={onClose} />
                  ) : (
                    <ReportCardDocumentView doc={data.document} verificationUrl={verificationUrl} unmapped={data.unmapped} />
                  )
                ) : (
                  <ReportCardDocument
                    data={data}
                    studentName={studentName}
                    subjectNames={{ ...subjectNames, ...data.subject_names }}
                    verificationUrl={verificationUrl}
                    preview={provisional ? previewMeta : undefined}
                  />
                )}
              </div>
            </div>
          )}
        </div>

        {/* Hidden iframe for browser print */}
        <iframe ref={printFrameRef} style={{ display: "none" }} title="print-frame" />

        {/* Print-specific styles — hides everything except the document */}
        <style>{`
          @media print {
            /* Hide all UI chrome */
            body > * { display: none !important; }
            /* Show only the modal overlay (nothing at all when printing is closed to this reader) */
            ${outputBlocked ? "" : "body > div[data-report-card-overlay] { display: flex !important; }"}

            /* Within the overlay, hide the toolbar */
            [data-toolbar] { display: none !important; }

            /* Reset the scroll container so the document fills the page */
            [data-scroll-area] {
              overflow: visible !important;
              background: #fff !important;
              padding: 0 !important;
            }

            /* The A4 document itself */
            #report-card-document {
              box-shadow: none !important;
              width: 100% !important;
              min-height: unset !important;
              page-break-inside: avoid;
            }

            @page {
              size: A4 portrait;
              margin: 0;
            }
          }

          /* Skeleton pulse animation */
          @keyframes rc-skeleton-pulse {
            0%, 100% { opacity: 1; }
            50%       { opacity: 0.4; }
          }
          .rc-skeleton {
            animation: rc-skeleton-pulse 1.5s ease-in-out infinite;
          }
        `}</style>
      </motion.div>
    </AnimatePresence>
  );
}
