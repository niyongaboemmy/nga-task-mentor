/**
 * A report card built from a published Report Card Studio template, drawn
 * by the Studio block renderer from the document's `studio` payload (the
 * engine result sliced to this learner, the brand kit, the school block and
 * the verification code). Same card as the Studio preview and the PDF.
 *
 * On a phone (or when the viewer picks it) the same template is shown as the
 * phone card (<PhoneReportCard>), which follows the app's dark mode; the
 * printed card is always light paper.
 *
 * Real cards never show the Studio's sample QR. A saved card always shows its
 * own: the Studio code once approved, else the card's verification link with
 * no code (before approval it is marked as a preview, and scanning it says so).
 * Only a preview with no saved card leaves the QR block out.
 *
 * Images: the server signs every brand image URL when it serves the document
 * (`asset_urls`), so learners and parents, who cannot read the asset store,
 * still see the school's logo, signatures and stamp. Staff fall back to the
 * authenticated asset loader.
 */
import { useCallback, useMemo, useState } from "react";
import type { TemplateDefinition } from "../../vendor/report-card-engine";
import type { ReportCardDocument } from "../../services/reportCardApi";
import { API_BASE_URL } from "../../utils/axiosConfig";
import { useAssetResolver } from "../../features/reportCardStudio/api/assets";
import { useMediaQuery } from "../../features/reportCardStudio/hooks/useMediaQuery";
import ReportCardView from "./blocks/ReportCardView";
import PhoneReportCard from "./blocks/PhoneReportCard";
import type { CardExtras, CardSchool } from "./blocks/types";
import type { StudioPayload } from "./studioPayload";
import { STUDIO_DOC_STRINGS as S } from "./studioDocumentStrings";

const ISSUED = new Set(["approved", "published"]);
type Layout = "paper" | "phone";

/** "/api/report-card-templates/assets/…" -> absolute URL on the API origin. */
function absolute(url: string): string {
  if (/^https?:\/\//i.test(url) || url.startsWith("data:")) return url;
  const origin = API_BASE_URL.replace(/\/api\/?$/, "");
  return `${origin}${url.startsWith("/") ? "" : "/"}${url}`;
}

function useDarkApp(): boolean {
  // The app's dark mode is a class on <html>; the media query only re-renders on OS changes.
  useMediaQuery("(prefers-color-scheme: dark)");
  return typeof document !== "undefined" && document.documentElement.classList.contains("dark");
}

export default function StudioDocumentView({
  doc,
  payload,
  verificationUrl,
  layout: forced,
}: {
  doc: ReportCardDocument;
  payload: StudioPayload;
  verificationUrl?: string | null;
  /** Force one view; by default phones get the phone card and others the printed card, with a switch. */
  layout?: Layout;
}) {
  const issued = ISSUED.has(doc.card.status);
  const narrow = useMediaQuery("(max-width: 640px)");
  const [picked, setPicked] = useState<Layout | null>(null);
  const layout: Layout = forced ?? picked ?? (narrow ? "phone" : "paper");
  const dark = useDarkApp();

  const staffResolve = useAssetResolver(payload.brand, payload.result.def.layout.theme);
  const signed = payload.asset_urls;
  const resolveAsset = useCallback(
    (ref: string) => {
      const s = signed?.[ref];
      return s ? absolute(s) : staffResolve(ref);
    },
    [signed, staffResolve],
  );

  const verification = useMemo(
    () => {
      if (payload.verification) return payload.verification;
      // A saved card has its own verification link (a preview with no record has none).
      const saved = !!verificationUrl && /\/report-card\/[^/?]+/.test(verificationUrl);
      return saved ? { code: "", version: doc.card.version, url: verificationUrl!, pending: !issued } : null;
    },
    [payload.verification, issued, verificationUrl, doc.card.version],
  );
  const def = useMemo<TemplateDefinition>(() => {
    const d = payload.result.def;
    if (verification) return d;
    return { ...d, layout: { ...d.layout, blocks: d.layout.blocks.map((b) => (b.type === "verification" ? { ...b, hidden: true } : b)) } };
  }, [payload.result.def, verification]);
  const school = useMemo<CardSchool>(() => ({ name: doc.school.name, ...(payload.school || {}) }) as CardSchool, [doc.school.name, payload.school]);
  const extras = useMemo<CardExtras>(() => {
    const id = String(payload.student_id);
    const a = doc.attendance;
    return {
      attendance: a ? { [id]: { present: a.present, absent: a.absent, late: a.late, total: a.total } } : undefined,
      attributes: { [id]: (doc.attributes || []).map((x) => ({ label: x.attribute_name, rating: x.rating })) },
      nextTermBegins: doc.next_term_begins_on,
      classTeacherComments: doc.comments?.class_teacher ? { [id]: doc.comments.class_teacher } : {},
      headTeacherComments: doc.comments?.head_teacher ? { [id]: doc.comments.head_teacher } : {},
    };
  }, [payload.student_id, doc.attendance, doc.attributes, doc.next_term_begins_on, doc.comments]);

  const common = {
    def,
    result: payload.result,
    studentId: payload.student_id,
    school,
    brand: payload.brand ?? null,
    resolveAsset,
    version: doc.card.version,
    verification,
    extras,
  };

  return (
    <div className="flex flex-col gap-3">
      {forced ? null : (
        <div role="group" aria-label={S.viewLabel} className="inline-flex self-end rounded-full border border-gray-200 p-0.5 text-xs dark:border-white/10 print:hidden">
          {(["paper", "phone"] as const).map((l) => (
            <button
              key={l}
              type="button"
              aria-pressed={layout === l}
              onClick={() => setPicked(l)}
              className={`rounded-full px-3 py-1 font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                layout === l ? "bg-primary text-white" : "text-gray-600 hover:bg-primary-soft dark:text-gray-300 dark:hover:bg-white/5"
              }`}
            >
              {l === "paper" ? S.paper : S.phone}
            </button>
          ))}
        </div>
      )}
      {layout === "phone" ? (
        <div className="mx-auto w-full max-w-[420px]">
          <PhoneReportCard {...common} dark={dark} hideVerification={!verification} />
        </div>
      ) : (
        <ReportCardView {...common} watermark={issued ? null : S.provisional} />
      )}
    </div>
  );
}
