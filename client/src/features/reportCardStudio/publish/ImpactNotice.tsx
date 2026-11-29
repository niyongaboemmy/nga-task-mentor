import { useCallback, useEffect, useState } from "react";
import { ClipboardList, Loader2 } from "lucide-react";
import axios from "../../../utils/axiosConfig";
import type { TemplateDefinition } from "../../../vendor/report-card-engine";
import { toStudioError } from "../api/errors";
import { useDelayedFlag } from "../hooks/useDelayedFlag";
import { Btn } from "../ui/controls";
import InfoTip from "../ui/InfoTip";
import { PUBLISH_STRINGS as P } from "./strings";

/** POST /report-card-templates/:id/publish-impact (server services/reportCardTemplates/publishImpact.ts). */
export interface PublishImpact {
  added: Array<{ key: string; label: string; level: string }>;
  removed: Array<{ key: string; label: string }>;
  entries: number;
  classes: Array<{ class_group_id: number; class_name: string | null; term: string; academic_year: string; learners: number; subjects: number; entries: number }>;
  truncated: boolean;
}

/**
 * The publish dialog's data-entry warning (plan §11.3): "Adds 117 entries
 * across 3 classes", the new required items and the classes affected.
 */
export default function ImpactNotice({ templateId, definition }: { templateId: number; definition: TemplateDefinition | null }) {
  const [state, setState] = useState<{ status: "idle" | "loading" | "ready" | "error"; data?: PublishImpact; error?: string }>({ status: "idle" });
  const run = useCallback(async () => {
    if (!definition) return;
    setState({ status: "loading" });
    try {
      const { data } = await axios.post<PublishImpact>(`/report-card-templates/${templateId}/publish-impact`, { definition });
      setState({ status: "ready", data });
    } catch (e) {
      setState({ status: "error", error: toStudioError(e).message });
    }
  }, [templateId, definition]);
  useEffect(() => {
    void run();
  }, [run]);
  const slow = useDelayedFlag(state.status === "loading");

  const d = state.data;
  return (
    <div className="rcs-item" aria-live="polite">
      <span className={`st ${d && d.entries > 0 ? "warn" : "info"}`} aria-hidden="true">
        <ClipboardList size={13} />
      </span>
      <div className="grid gap-1">
        <b className="inline-flex items-center gap-1">
          {P.impact.title} <InfoTip term="requirement" />
        </b>
        {state.status === "loading" || state.status === "idle" ? (
          <small className="inline-flex min-h-[18px] items-center gap-2">{slow ? (<><Loader2 size={13} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> {P.impact.checking}</>) : null}</small>
        ) : state.status === "error" ? (
          <small style={{ color: "var(--bad)" }}>{P.impact.failed}</small>
        ) : d && d.entries > 0 ? (
          <>
            <small style={{ color: "var(--warn)" }}>{P.impact.adds(d.entries, d.classes.length)}</small>
            {d.added.length ? <small>{P.impact.items(d.added.map((a) => a.label).join(", "))}</small> : null}
            <small className="rcs-hint">{d.classes.slice(0, 6).map((c) => P.impact.perClass(c.class_name || `#${c.class_group_id}`, c.entries)).join(" · ")}</small>
            {d.truncated ? <small className="rcs-hint">{P.impact.truncated}</small> : null}
            <small className="rcs-hint">{P.impact.hint}</small>
          </>
        ) : (
          <>
            <small>{P.impact.none}</small>
            {d?.removed.length ? <small className="rcs-hint">{P.impact.removed(d.removed.map((r) => r.label).join(", "))}</small> : null}
          </>
        )}
      </div>
      {state.status === "error" ? (
        <Btn size="sm" onClick={() => void run()}>
          {P.impact.retry}
        </Btn>
      ) : (
        <span />
      )}
    </div>
  );
}
