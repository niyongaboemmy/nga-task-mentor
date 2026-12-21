import type { ReactNode } from "react";
import { Link, useInRouterContext } from "react-router-dom";
import { Clock3, FileX2, Info, Lock, Printer, type LucideIcon } from "lucide-react";
import type { ReportCardAccessCode, ReportCardAudience } from "../../../services/reportCardApi";

/**
 * Why a report card (or its download / print-out) is not available, in plain
 * words for the person reading it. One friendly state per server code
 * (server/src/services/reportCardRelease.ts): no blame, no internal words, and
 * never the school's reason for a hold.
 *
 * The wording follows the reader (`audience`): a student reads "your report
 * card", a parent or a teacher "the report card". Unknown reader = neutral.
 */

/** Where a school changes what is released (routes/routeConfig.tsx). */
export const REPORT_CARD_SETTINGS_PATH = "/report-cards/settings";

type Reader = ReportCardAudience | null | undefined;

interface Copy {
  Icon: LucideIcon;
  title: string;
  text: string;
  /** The reader has something to settle: shown in the warning colour. */
  warn?: boolean;
}

const isStaff = (a: Reader) => a === "teacher" || a === "manager" || a === "admin";

function copyFor(code: ReportCardAccessCode, audience: Reader): Copy {
  const mine = audience === "student";
  const card = mine ? "Your report card" : "The report card";
  const school = mine ? "your school" : "the school";
  switch (code) {
    case "NO_CARD":
      return {
        Icon: FileX2,
        title: "No report card this term",
        text: mine ? "Your school is not issuing a report card for you this term. The school office can tell you more." : "The school is not issuing a report card for this student this term.",
      };
    case "NOT_PUBLISHED":
      return {
        Icon: Clock3,
        title: `${card} is not ready yet`,
        text: `${mine ? "Your school" : "The school"} will publish it when marks are final.`,
      };
    case "AUDIENCE_OFF":
      return {
        Icon: Lock,
        title: "Not released yet",
        text:
          audience === "student"
            ? "Your report card is ready, but your school has not opened it to students yet."
            : audience === "parent"
              ? "The report card is ready, but the school has not opened it to parents yet."
              : isStaff(audience)
                ? "This report card is published, but the school has not opened published cards to teachers yet."
                : `The report card is ready, but ${school} has not opened it yet.`,
      };
    case "VIEW_HELD":
      return {
        Icon: Lock,
        title: "Access restricted",
        // The school's own words (viewHeldMessage in server/src/services/reportCardRelease.ts).
        text: `School requirements not yet met due to outstanding fees. Kindly clear the balance to access ${mine ? "your" : audience === "parent" ? "your child's" : "the"} results.`,
        warn: true,
      };
    case "DOWNLOAD_OFF":
    case "DOWNLOAD_HELD":
      return {
        Icon: Info,
        title: "Downloading is not available",
        text: `You can read ${mine ? "your" : "the"} card here. Downloading is not available.`,
      };
    case "PRINT_HELD":
      return {
        Icon: Printer,
        title: "Printing is on hold for this card",
        text: isStaff(audience)
          ? "It cannot be printed or downloaded until the hold is lifted."
          : `You can read ${mine ? "your" : "the"} card here. Printing and downloading are not available.`,
      };
  }
}

/** The one sentence of a notice, for tooltips and `title`s. */
// eslint-disable-next-line react-refresh/only-export-components
export function accessNoticeText(code: ReportCardAccessCode, audience?: Reader): string {
  const c = copyFor(code, audience);
  return code === "PRINT_HELD" ? `${c.title}. ${c.text}` : c.text;
}

export interface AccessNoticeProps {
  code: ReportCardAccessCode;
  /** Who is reading; decides "your" / "the". Leave out when unknown. */
  audience?: Reader;
  /**
   * panel: a full state in place of the card. inline: a small note where a
   * button would be. bar: a slim line on the dark preview toolbar.
   */
  variant?: "panel" | "inline" | "bar";
  /** Extra controls under a panel (for example a Close or Try again button). */
  children?: ReactNode;
  className?: string;
}

function SettingsLink({ className }: { className: string }) {
  const inRouter = useInRouterContext();
  const label = "Report card settings";
  return inRouter ? (
    <Link to={REPORT_CARD_SETTINGS_PATH} className={className} data-testid="access-notice-settings">
      {label}
    </Link>
  ) : (
    <a href={REPORT_CARD_SETTINGS_PATH} className={className} data-testid="access-notice-settings">
      {label}
    </a>
  );
}

export default function AccessNotice({ code, audience, variant = "panel", children, className = "" }: AccessNoticeProps) {
  const { Icon, title, text, warn } = copyFor(code, audience);
  // Only the staff who run the release settings get the way to them.
  const settings = code === "PRINT_HELD" && audience === "manager";
  const testId = `access-notice-${code}`;

  if (variant === "inline") {
    return (
      <p
        role="note"
        data-testid={testId}
        data-access-code={code}
        className={`flex items-start gap-1.5 text-xs leading-relaxed text-text-secondary-light dark:text-text-secondary-dark ${className}`}
      >
        <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden />
        <span>
          {code === "PRINT_HELD" ? `${title}. ${text}` : text}
          {settings && (
            <>
              {" "}
              <SettingsLink className="font-semibold text-blue-700 underline-offset-2 hover:underline dark:text-blue-300" />
            </>
          )}
        </span>
      </p>
    );
  }

  if (variant === "bar") {
    return (
      <p role="note" data-testid={testId} data-access-code={code} className={`flex items-center gap-1.5 text-xs text-amber-200 ${className}`}>
        <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
        <span>
          <strong className="font-semibold">{title}.</strong> {text}
          {settings && (
            <>
              {" "}
              <SettingsLink className="font-semibold text-white underline underline-offset-2" />
            </>
          )}
        </span>
      </p>
    );
  }

  return (
    <div
      role="status"
      data-testid={testId}
      data-access-code={code}
      className={`flex flex-col items-center rounded-2xl border px-5 py-8 text-center ${
        warn ? "border-amber-300 bg-amber-50 dark:border-amber-700/60 dark:bg-amber-900/15" : "border-gray-200 bg-white dark:border-border-dark/40 dark:bg-card-dark/40"
      } ${className}`}
    >
      <span
        className={`flex h-11 w-11 items-center justify-center rounded-full ${
          warn ? "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300" : "bg-blue-50 text-blue-600 dark:bg-blue-900/30 dark:text-blue-300"
        }`}
      >
        <Icon className="h-5 w-5" aria-hidden />
      </span>
      <p className="mt-3 text-sm font-semibold text-text-primary-light dark:text-text-primary-dark">{title}</p>
      <p className="mt-1 max-w-sm text-xs leading-relaxed text-text-secondary-light dark:text-text-secondary-dark">{text}</p>
      {settings && (
        <SettingsLink className="mt-4 inline-flex min-h-[40px] items-center rounded-full border border-blue-200 px-4 text-xs font-semibold text-blue-700 hover:bg-blue-50 dark:border-blue-800 dark:text-blue-300 dark:hover:bg-blue-900/20" />
      )}
      {children && <div className="mt-4 flex flex-wrap items-center justify-center gap-2">{children}</div>}
    </div>
  );
}
