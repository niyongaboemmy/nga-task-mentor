/* eslint-disable react-refresh/only-export-components -- the chips and their data hooks belong together */
/**
 * "Use this card for": one chip for the whole school and one per programme.
 * A programme uses one card at a time, so picking one here moves it from
 * its current card (the server does the move in one transaction). The
 * clicked chip shows a spinner; on failure it stays as it was and a toast
 * offers Retry; on success the toast offers Undo.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { studioApi } from "../api/studioApi";
import { toStudioError } from "../api/errors";
import type { TemplateBinding } from "../api/types";
import { studioActions as A } from "../store/studioSlice";
import { useStudio, useStudioDispatch } from "../store/hooks";
import { useDelayedFlag } from "../hooks/useDelayedFlag";
import { Skeleton } from "../../../components/ui/Skeleton";
import { Btn } from "../ui/controls";
import { notify } from "../ui/notify";
import { GroupTitle } from "./fields";
import { publishApi, type CoverageRow, type Programme } from "./publishApi";
import { GUIDE_STRINGS } from "./strings";

const S = GUIDE_STRINGS.publish;
const NO_BINDINGS: TemplateBinding[] = [];
export const BINDINGS_GROUP_ID = "rcs6-bindings";

type Chip = { key: string; scope: "tenant" | "program"; scope_id: number | null; name: string };

const chipKey = (b: Pick<TemplateBinding, "scope" | "scope_id">) => `${b.scope}:${b.scope_id ?? 0}`;

/** A readable name for any binding (also used by the checklist). */
export function useBindingName(programmes: Programme[]) {
  return useCallback(
    (b: TemplateBinding) => {
      if (b.label) return b.label;
      if (b.scope === "tenant") return S.wholeSchool;
      if (b.scope === "program") return programmes.find((p) => p.id === b.scope_id)?.name || S.programme(Number(b.scope_id));
      return `${b.scope.replace("_", " ")} ${b.scope_id ?? ""}`.trim();
    },
    [programmes],
  );
}

export function useProgrammes() {
  const [programmes, setProgrammes] = useState<Programme[]>([]);
  const [coverage, setCoverage] = useState<CoverageRow[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async (manual = false) => {
    setStatus("loading");
    setError(null);
    const [p, c] = await Promise.allSettled([publishApi.programmes(), publishApi.coverage()]);
    if (c.status === "fulfilled") setCoverage(c.value);
    if (p.status === "fulfilled") {
      setProgrammes(p.value);
      setStatus("ready");
      if (manual) notify.success(S.programmesLoaded);
    } else {
      const err = toStudioError(p.reason);
      setStatus("error");
      setError(err.message);
      notify.error(`${S.programmesFailed} ${err.message}`, { actionLabel: S.retry, onAction: () => void load(true) });
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  return { programmes, coverage, status, error, reload: load, setCoverage };
}

export default function BindingChips({ data }: { data: ReturnType<typeof useProgrammes> }) {
  const dispatch = useStudioDispatch();
  const templateId = useStudio((s) => s.templateId);
  const readOnly = useStudio((s) => s.readOnly);
  const bindings = useStudio((s) => s.template?.bindings ?? NO_BINDINGS);
  const [busy, setBusy] = useState<string | null>(null);
  const { programmes, coverage, status, error, reload } = data;
  const showSkeleton = useDelayedFlag(status === "loading");

  const chips = useMemo<Chip[]>(
    () => [{ key: "tenant:0", scope: "tenant", scope_id: null, name: S.wholeSchool }, ...programmes.map((p) => ({ key: `program:${p.id}`, scope: "program" as const, scope_id: p.id, name: p.name || S.programme(p.id) }))],
    [programmes],
  );

  /** The other template a programme (or the whole school) uses today. */
  const usedBy = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of coverage as Array<CoverageRow & { binding?: { scope?: string; scope_id?: number | null } | null }>) {
      if (!r.template_id || r.template_id === templateId || !r.template_name || !r.binding?.scope) continue;
      if (r.binding.scope === "program" || r.binding.scope === "tenant") m.set(`${r.binding.scope}:${r.binding.scope_id ?? 0}`, r.template_name);
    }
    return m;
  }, [coverage, templateId]);

  const save = async (next: TemplateBinding[], previous: TemplateBinding[], chip: Chip, on: boolean, undoing = false) => {
    if (templateId == null) return;
    setBusy(chip.key);
    try {
      const saved = await studioApi.putBindings(templateId, next);
      dispatch(A.templateMetaUpdated({ bindings: Array.isArray(saved) ? saved : next }));
      const from = usedBy.get(chip.key);
      const msg = !on ? S.unbound(chip.name) : from ? S.movedFrom(chip.name, from) : S.bound(chip.name);
      if (undoing) notify.info(msg);
      else notify.success(msg, { undo: () => void save(previous, next, chip, !on, true) });
      void publishApi
        .coverage()
        .then(data.setCoverage)
        .catch(() => undefined);
    } catch (e) {
      const err = toStudioError(e);
      notify.error(`${S.bindFailed(chip.name)} ${err.message}`, { actionLabel: S.retry, onAction: () => void save(next, previous, chip, on, undoing) });
    } finally {
      setBusy(null);
    }
  };

  const toggle = (chip: Chip) => {
    if (busy || readOnly) return;
    const on = !bindings.some((b) => chipKey(b) === chip.key);
    const rest = bindings.filter((b) => chipKey(b) !== chip.key).map(({ scope, scope_id, card_kind }) => ({ scope, scope_id, card_kind }));
    const next: TemplateBinding[] = on ? [...rest, { scope: chip.scope, scope_id: chip.scope_id, card_kind: "any" }] : rest;
    void save(next, bindings, chip, on);
  };

  return (
    <div className="rcs-grp" id={BINDINGS_GROUP_ID} tabIndex={-1} aria-busy={status === "loading"}>
      <GroupTitle>{S.bind}</GroupTitle>
      {status === "loading" && showSkeleton ? (
        <div className="rcs6-chips" aria-hidden="true">
          {[96, 120, 84, 110].map((w, i) => (
            <Skeleton key={i} className="h-7 rounded-full" style={{ width: w }} />
          ))}
        </div>
      ) : (
        <div className="rcs6-chips" role="group" aria-label={S.bind}>
          {(status === "ready" ? chips : chips.slice(0, 1)).map((c) => {
            const pressed = bindings.some((b) => chipKey(b) === c.key);
            const other = usedBy.get(c.key);
            return (
              <button
                key={c.key}
                type="button"
                className={`rcs6-chip${busy === c.key ? " busy" : ""}`}
                aria-pressed={pressed}
                aria-busy={busy === c.key}
                disabled={readOnly || (!!busy && busy !== c.key)}
                title={other && !pressed ? S.nowUses(other) : undefined}
                onClick={() => toggle(c)}
              >
                {busy === c.key ? <span className="rcs6-spin" aria-hidden="true" /> : null}
                {c.name}
                {other && !pressed ? <span className="mark" aria-label={S.nowUses(other)}>·</span> : null}
              </button>
            );
          })}
        </div>
      )}
      {status === "error" ? (
        <div className="rcs-row">
          <p className="rcs6-err grow" role="alert">
            {S.programmesFailed} {error}
          </p>
          <Btn size="sm" onClick={() => void reload(true)}>
            {S.retry}
          </Btn>
        </div>
      ) : status === "ready" && !programmes.length ? (
        <p className="rcs-hint">{S.noProgrammes}</p>
      ) : null}
      <p className="rcs-hint">{S.bindHint}</p>
    </div>
  );
}
