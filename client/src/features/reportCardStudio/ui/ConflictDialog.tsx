import { useState } from "react";
import { Loader2 } from "lucide-react";
import type { TemplateDefinition } from "../../../vendor/report-card-engine";
import type { TemplateDetail } from "../api/types";
import { changedAreas } from "../store/patches";
import { useRelativeTime } from "../hooks/useRelativeTime";
import StudioDialog from "./StudioDialog";
import { Btn } from "./controls";
import { STUDIO_STRINGS as T } from "./strings";

export type ConflictChoice = "keep_mine" | "use_theirs" | "copy_mine";

/**
 * 409 on autosave (plan 8.5): who changed it and when, the changed areas side
 * by side, and three ways out. `onChoose` resolves when the choice is done.
 */
export default function ConflictDialog({
  theirs,
  mine,
  onChoose,
}: {
  theirs: TemplateDetail;
  mine: TemplateDefinition;
  onChoose: (c: ConflictChoice) => Promise<void>;
}) {
  const [busy, setBusy] = useState<ConflictChoice | null>(null);
  const when = useRelativeTime(theirs.template.draft_updated_at);
  const who = theirs.template.draft_updated_by?.name;
  const areas = changedAreas(theirs.draft, mine);
  const choose = async (c: ConflictChoice) => {
    setBusy(c);
    try {
      await onChoose(c);
    } finally {
      setBusy(null);
    }
  };
  const option = (c: ConflictChoice, label: string, hint: string, pri?: boolean) => (
    <div className="rcs-item">
      <span className="st info">{c === "keep_mine" ? "1" : c === "use_theirs" ? "2" : "3"}</span>
      <div>
        <b>{label}</b>
        <small>{hint}</small>
      </div>
      <Btn size="sm" variant={pri ? "pri" : undefined} disabled={!!busy} onClick={() => void choose(c)}>
        {busy === c ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : null}
        {label}
      </Btn>
    </div>
  );
  return (
    <StudioDialog label={T.conflict.title} onClose={() => undefined} closeOnScrim={false} wide>
      <h2>{T.conflict.title}</h2>
      <p className="rcs-hint">{who ? T.conflict.changedBy(who, when ? (when === "just now" ? when : `${when} ago`) : "") : T.conflict.changedUnknown}</p>
      {areas.length ? (
        <div className="rcs-grp">
          <h3>{T.conflict.areas}</h3>
          <div className="flex flex-wrap gap-1.5">
            {areas.map((a) => (
              <span key={a} className="rcs-pill">
                {a}
              </span>
            ))}
          </div>
        </div>
      ) : null}
      <div className="rcs-list">
        {option("keep_mine", T.conflict.keepMine, T.conflict.keepMineHint, true)}
        {option("use_theirs", T.conflict.useTheirs, T.conflict.useTheirsHint)}
        {option("copy_mine", T.conflict.copyMine, T.conflict.copyMineHint)}
      </div>
    </StudioDialog>
  );
}
