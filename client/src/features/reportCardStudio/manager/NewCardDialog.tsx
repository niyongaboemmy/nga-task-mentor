/**
 * New card: start from a ready-made card (server presets, falling back to
 * the engine's built-in ones) or copy one of the school's cards, then name
 * it (V20: 3-120 characters, unique). Opens the new card at step 1.
 */
import { useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { PRESET_KEYS, presetDefinition } from "../../../vendor/report-card-engine";
import type { TemplateDefinition } from "../../../vendor/report-card-engine";
import { toStudioError } from "../api/errors";
import StudioDialog from "../ui/StudioDialog";
import { Btn } from "../ui/controls";
import { RowsSkeleton } from "../ui/skeletons";
import { notify } from "../ui/notify";
import { useDelayedFlag } from "../hooks/useDelayedFlag";
import { managerApi } from "./api";
import TemplateThumb from "./TemplateThumb";
import { validName } from "./helpers";
import type { ManagerTemplate, WireDetail } from "./types";
import { MANAGER_STRINGS as M } from "./strings";

interface StartOption {
  from: string;
  title: string;
  hint: string;
  def: TemplateDefinition | null;
}

const builtIn = (): StartOption[] =>
  PRESET_KEYS.map((k) => ({ from: `preset:${k}`, title: M.newDialog.presetNames[k] ?? k, hint: M.newDialog.presetHints[k] ?? "", def: presetDefinition(k) }));

export default function NewCardDialog({ templates, onClose, onCreated }: { templates: ManagerTemplate[]; onClose: () => void; onCreated: (d: WireDetail) => void }) {
  const [presets, setPresets] = useState<StartOption[] | null>(null);
  const [from, setFrom] = useState("preset:cambridge");
  const [name, setName] = useState<string>(M.newDialog.defaultName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const showSkeleton = useDelayedFlag(!presets);

  useEffect(() => {
    let live = true;
    managerApi
      .presets()
      .then((list) => {
        if (!live) return;
        setPresets(list.length ? list.map((p) => ({ from: p.from || `preset:${p.key}`, title: M.newDialog.presetNames[p.key] ?? p.name, hint: M.newDialog.presetHints[p.key] ?? "", def: p.definition })) : builtIn());
      })
      .catch(() => {
        if (!live) return;
        setPresets(builtIn());
        notify.info(M.newDialog.presetsFailed);
      });
    return () => {
      live = false;
    };
  }, []);

  const copies = useMemo(() => templates.filter((t) => t.status !== "archived"), [templates]);
  const v = name.trim();
  const taken = templates.some((t) => t.name.trim().toLowerCase() === v.toLowerCase());
  const problem = !validName(v) ? M.newDialog.nameRule : taken ? M.newDialog.nameTaken : null;

  const create = async () => {
    if (problem || busy) return;
    setBusy(true);
    setError(null);
    try {
      const created = await managerApi.create({ from, name: v });
      notify.success(M.toasts.created(v));
      onCreated(created);
    } catch (e) {
      const err = toStudioError(e);
      const msg = err.code === "NAME_TAKEN" ? M.newDialog.nameTaken : err.message;
      setError(msg);
      notify.error(msg, err.code === "NAME_TAKEN" ? {} : { actionLabel: M.errors.retry, onAction: () => void create() });
      setBusy(false);
    }
  };

  const tile = (o: StartOption) => (
    <button key={o.from} type="button" className="rcs-tile !p-0 overflow-hidden text-left" aria-pressed={from === o.from} onClick={() => setFrom(o.from)} disabled={busy}>
      {o.def ? <TemplateThumb id={0} def={o.def} stamp={null} className="!h-[110px]" /> : null}
      <span className="grid gap-0.5 p-2.5">
        <b>{o.title}</b>
        {o.hint ? <span>{o.hint}</span> : null}
      </span>
    </button>
  );

  return (
    <StudioDialog label={M.newDialog.title} onClose={busy ? () => undefined : onClose} wide>
      <h2>{M.newDialog.title}</h2>
      <div aria-busy={!presets}>
        {presets ? <div className="rcs-tiles">{presets.map((p) => tile(p))}</div> : showSkeleton ? <RowsSkeleton rows={3} /> : <div style={{ minHeight: 132 }} />}
        <span className="sr-only" role="status" aria-live="polite">
          {presets ? "" : M.newDialog.loading}
        </span>
      </div>
      {copies.length ? (
        <div className="grid gap-1.5">
          <span className="rcs-hint">{M.newDialog.copyFrom}</span>
          <div className="flex flex-wrap gap-1.5">
            {copies.map((t) => (
              <button key={t.id} type="button" className="rcs-chip" aria-pressed={from === `template:${t.id}`} onClick={() => setFrom(`template:${t.id}`)} disabled={busy}>
                {t.name}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      <label className="rcs-hint grid gap-1" htmlFor="rcs-new-card-name">
        {M.newDialog.nameLabel}
        <input
          id="rcs-new-card-name"
          type="text"
          className="rounded-xl border border-[var(--line)] bg-[var(--raised)] px-3 py-2 text-[var(--fg)]"
          value={name}
          maxLength={140}
          aria-invalid={!!problem || !!error}
          aria-describedby="rcs-new-card-name-err"
          onChange={(e) => {
            setName(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => e.key === "Enter" && void create()}
        />
        <span id="rcs-new-card-name-err" style={{ color: "var(--bad)" }} aria-live="polite">
          {error || problem || ""}
        </span>
      </label>
      <div className="rcs-row justify-end">
        <Btn variant="ghost" onClick={onClose} disabled={busy}>
          {M.newDialog.cancel}
        </Btn>
        <Btn variant="pri" onClick={() => void create()} disabled={busy || !!problem}>
          {busy ? (
            <>
              <Loader2 size={14} className="animate-spin" aria-hidden="true" /> {M.newDialog.creating}
            </>
          ) : (
            M.newDialog.create
          )}
        </Btn>
      </div>
    </StudioDialog>
  );
}
