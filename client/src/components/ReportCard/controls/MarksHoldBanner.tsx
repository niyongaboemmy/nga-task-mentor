import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { Lock } from "lucide-react";
import axios from "../../../utils/axiosConfig";
import { usePermissions } from "../../../hooks/usePermissions";

/**
 * Shown to a student whose "Can view" is off: the school's message, above
 * every page, since their marks are hidden on all of them
 * (server/src/services/marksHold.ts). Checked again on each page change, so
 * it goes away soon after the school lifts the hold.
 */
export default function MarksHoldBanner() {
  const { can } = usePermissions();
  const student = can("REPORT_CARDS_VIEW_OWN") && !can("REPORT_CARDS_VIEW_ALL");
  const { pathname } = useLocation();
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!student) return;
    let live = true;
    axios
      .get("/report-cards/marks-hold")
      .then((r) => live && setMessage(r.data?.data?.held ? r.data.data.message : null))
      // The marks stay hidden by the server whatever happens here.
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [student, pathname]);

  // The report cards page says it itself, in place of the card.
  if (!student || !message || pathname === "/my-report-cards") return null;
  const [title, ...rest] = message.split(": ");
  return (
    <div
      role="status"
      data-testid="marks-hold-banner"
      className="mb-4 flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-amber-900 dark:border-amber-700/60 dark:bg-amber-900/15 dark:text-amber-100"
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">
        <Lock className="h-4 w-4" aria-hidden />
      </span>
      <div className="min-w-0">
        <p className="text-sm font-semibold">{title}</p>
        <p className="mt-0.5 text-sm leading-relaxed">{rest.join(": ")}</p>
      </div>
    </div>
  );
}
