import type { CardView } from "../../../vendor/report-card-engine";
import type { CardKey, SaveState, StudioState } from "./studioSlice";

export const cardKeyToView = (card: CardKey): CardView => (card === "year" ? { kind: "annual" } : { kind: "termly", term: Number(card.slice(1)) || 1 });
export const viewToCardKey = (v: CardView): CardKey => (v.kind === "annual" ? "year" : `t${v.term}`);

/** The worst of the two save channels, for the top bar. */
export function overallSave(s: Pick<StudioState, "save" | "brandSave">): SaveState {
  const rank: Record<string, number> = { conflict: 6, error: 5, offline: 4, retrying: 3, saving: 2, idle: 1, saved: 0 };
  const a = s.save;
  const b = s.brandSave;
  const pick = (rank[b.status] ?? 0) > (rank[a.status] ?? 0) ? b : a;
  const at = [a.at, b.at].filter(Boolean).sort().pop();
  return { ...pick, at };
}

export const hasUnsaved = (s: Pick<StudioState, "save" | "brandSave">) => s.save.rev > s.save.savedRev || s.brandSave.rev > s.brandSave.savedRev;

/** The version number the preview should print: the next one while there are unpublished edits. */
export function previewVersion(s: Pick<StudioState, "template">): number {
  const t = s.template;
  if (!t) return 1;
  const live = t.current_version ?? 0;
  return t.status === "draft" || t.has_unpublished_edits || live === 0 ? live + 1 : live;
}
