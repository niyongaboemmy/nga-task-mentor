/**
 * The settings AI suggested from the reference example, as a checklist.
 * The chosen ones are applied together as one undoable edit; a change that
 * would leave the card with blockers is skipped (applySuggestion).
 */
import { useMemo, useState } from "react";
import { Sparkles } from "lucide-react";
import { useStudio } from "../store/hooks";
import { useStudioActions } from "../shell/actionsContext";
import StudioDialog from "../ui/StudioDialog";
import { Btn } from "../ui/controls";
import { notify } from "../ui/notify";
import type { ReferenceSuggestion } from "../manager/types";
import { applySuggestion, suggestionItems, type AppliedSuggestion } from "./applySuggestion";
import { REFERENCE_STRINGS as R } from "./strings";

type ItemKey = "preset" | "orientation" | `c${number}`;

export default function SuggestDialog({ suggestion, onClose }: { suggestion: ReferenceSuggestion; onClose: () => void }) {
  const actions = useStudioActions();
  const draft = useStudio((s) => s.doc?.draft ?? null);
  const shown = useMemo(() => (draft ? suggestionItems(draft, suggestion) : { preset: false, orientation: false }), [draft, suggestion]);
  const labels = { preset: R.presetItem(R.presetNames[suggestion.preset] ?? suggestion.preset), orientation: R.orientationItem(suggestion.orientation) };
  const items = useMemo(() => {
    const out: Array<{ key: ItemKey; label: string; note?: string }> = [];
    if (shown.preset) out.push({ key: "preset", label: labels.preset, note: R.presetNote });
    if (shown.orientation) out.push({ key: "orientation", label: labels.orientation });
    suggestion.changes.forEach((c, i) => out.push({ key: `c${i}`, label: c.label }));
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, suggestion]);
  // Everything is ticked except replacing the whole card, which is a bigger step.
  const [picked, setPicked] = useState<Set<ItemKey>>(() => new Set(items.filter((i) => i.key !== "preset").map((i) => i.key)));
  const count = items.filter((i) => picked.has(i.key)).length;

  const toggle = (k: ItemKey) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });

  const apply = () => {
    if (!count) return;
    let result: AppliedSuggestion | null = null;
    const pick = {
      preset: picked.has("preset"),
      orientation: picked.has("orientation"),
      changes: suggestion.changes.map((_, i) => i).filter((i) => picked.has(`c${i}`)),
    };
    const changed = actions.edit(
      R.editLabel,
      (d) => {
        result = applySuggestion(d.draft, suggestion, pick, labels);
        d.draft = result.definition;
      },
      { quiet: true },
    );
    const r = result as AppliedSuggestion | null;
    if (!changed || !r || !r.applied.length) {
      notify.info(R.nothingApplied);
      return;
    }
    const msg = r.skipped.length ? R.appliedSkipped(r.applied.length, r.skipped.length) : R.applied(r.applied.length);
    notify.success(msg, { undo: () => actions.undo() });
    onClose();
  };

  return (
    <StudioDialog label={R.suggestTitle} onClose={onClose} wide>
      <div className="grid gap-1">
        <h2 className="flex items-center gap-2">
          <Sparkles size={17} className="text-[var(--accent-text)]" aria-hidden="true" /> {R.suggestTitle}
        </h2>
        <p className="rcs-hint">{items.length ? R.suggestText : R.suggestNone}</p>
      </div>
      {items.length ? (
        <>
          <div className="rcs-row justify-end">
            <Btn size="sm" variant="ghost" onClick={() => setPicked(new Set(items.map((i) => i.key)))}>
              {R.selectAll}
            </Btn>
            <Btn size="sm" variant="ghost" onClick={() => setPicked(new Set())}>
              {R.selectNone}
            </Btn>
          </div>
          <ul className="rcs-sugg" aria-label={R.suggestTitle}>
            {items.map((i) => (
              <li key={i.key}>
                <label>
                  <input type="checkbox" checked={picked.has(i.key)} onChange={() => toggle(i.key)} />
                  <span>
                    <b>{i.label}</b>
                    {i.note ? <small>{i.note}</small> : null}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {suggestion.notes ? (
        <div className="rcs-notice !m-0">
          <b>{R.notes}: </b>
          {suggestion.notes}
        </div>
      ) : null}
      <div className="rcs-row justify-end">
        <Btn variant="ghost" onClick={onClose}>
          {R.cancel}
        </Btn>
        {items.length ? (
          <Btn variant="pri" onClick={apply} disabled={!count}>
            {R.apply(count)}
          </Btn>
        ) : null}
      </div>
    </StudioDialog>
  );
}
