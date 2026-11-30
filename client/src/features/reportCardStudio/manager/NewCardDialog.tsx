/**
 * New card: pick where the card starts from, in sections of preview cards:
 * the school's own cards (copied), the shared library (cards other schools
 * published), the ready-made cards and a blank card. Optionally add an
 * example of the card the school uses today; it is uploaded to the new
 * template after Create and the Studio opens with it beside the card.
 * With an example and AI building available, "Build it from my example with
 * AI" is offered (selected by default): after the upload the server builds
 * the whole card from it while a stepper shows the progress (Cancel stops
 * waiting); the Studio then opens with the example beside the card and the
 * "Built from your example" panel, or, when AI fails, with Retry build.
 * The body scrolls; the name and Create stay in a sticky footer.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Loader2, Search, Wand2, X } from "lucide-react";
import { BLANK_KEY, PRESET_KEYS, blankDefinition, presetDefinition } from "../../../vendor/report-card-engine";
import type { TemplateDefinition } from "../../../vendor/report-card-engine";
import { toStudioError } from "../api/errors";
import { studioSession } from "../canvas/session";
import StudioDialog from "../ui/StudioDialog";
import InfoTip from "../ui/InfoTip";
import { Btn } from "../ui/controls";
import { notify } from "../ui/notify";
import { carryToast, flushCarriedToasts } from "../ui/carryToast";
import { useDelayedFlag } from "../hooks/useDelayedFlag";
import ReferenceDrop from "../reference/ReferenceDrop";
import ReferenceFileTile from "../reference/ReferenceFileTile";
import { isPdfFile } from "../reference/referenceFile";
import { useStartFlags } from "../reference/useStudioFlags";
import { buildErrorText, isAborted, providerName, useAiBuild } from "../reference/aiBuild";
import BuildProgress from "../reference/BuildProgress";
import { REFERENCE_STRINGS } from "../reference/strings";
import { managerApi, startApi } from "./api";
import { bindingLabel } from "./bindingsFlow";
import type { Directory } from "./directory";
import LibraryItemDialog from "./LibraryItemDialog";
import { StartCard, StartCardSkeleton, type StartCardMenu } from "./StartCard";
import { copyName, statusOf, validName } from "./helpers";
import type { LibraryItem, ManagerTemplate, WireDetail } from "./types";
import { MANAGER_STRINGS as M } from "./strings";

const D = M.newDialog;
const B = REFERENCE_STRINGS.build;
/** Above this many of the school's cards, a search box filters them. */
export const SEARCH_FROM = 6;

interface StartOption {
  from: string;
  title: string;
  hint: string;
  tags: string[];
  def: TemplateDefinition | null;
}

/** The engine's own preset when the server sends none (or an older server without definitions). */
const presetDef = (key: string): TemplateDefinition | null => ((PRESET_KEYS as readonly string[]).includes(key) ? presetDefinition(key as (typeof PRESET_KEYS)[number]) : null);
const option = (key: string, from: string, name: string, def: TemplateDefinition | null): StartOption => ({
  from,
  title: D.presetNames[key] ?? name,
  hint: D.presetHints[key] ?? "",
  tags: D.presetTags[key] ?? [],
  def: def ?? presetDef(key),
});
const builtIn = (): StartOption[] => PRESET_KEYS.map((k) => option(k, `preset:${k}`, k, null));

const BLANK_FROM = BLANK_KEY;
const norm = (s: string) => s.trim().toLowerCase();

export interface NewCardDialogProps {
  templates: ManagerTemplate[];
  /** Programme names for the school's cards (shared directory); optional. */
  dir?: Directory | null;
  onClose: () => void;
  onCreated: (d: WireDetail) => void;
}

export default function NewCardDialog({ templates, dir = null, onClose, onCreated }: NewCardDialogProps) {
  const [presets, setPresets] = useState<StartOption[] | null>(null);
  const [library, setLibrary] = useState<LibraryItem[] | null>(null);
  const [libraryFailed, setLibraryFailed] = useState(false);
  const [canManageLibrary, setCanManageLibrary] = useState(false);
  const [from, setFrom] = useState("preset:cambridge");
  const [query, setQuery] = useState("");
  const [name, setName] = useState<string>(D.defaultName);
  const [nameTouched, setNameTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [example, setExample] = useState<File | null>(null);
  const [exampleUrl, setExampleUrl] = useState<string | null>(null);
  const [editing, setEditing] = useState<LibraryItem | null>(null);
  const [aiPick, setAiPick] = useState(true);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [buildingId, setBuildingId] = useState<number | null>(null);
  const flags = useStartFlags();
  const { progress, run: runBuild, cancel: cancelBuild } = useAiBuild();
  const aiOffered = !!example && !!flags?.aiBuild;
  const willBuild = aiOffered && aiPick;
  const showPresetSkeleton = useDelayedFlag(!presets);
  const showLibrarySkeleton = useDelayedFlag(library == null && !libraryFailed);
  const blank = useMemo(() => {
    try {
      return blankDefinition();
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    let live = true;
    Promise.resolve()
      .then(() => managerApi.presets())
      .then((list) => {
        if (!live) return;
        setPresets(list?.length ? list.map((p) => option(p.key, p.from || `preset:${p.key}`, p.name, p.definition)) : builtIn());
      })
      .catch(() => {
        if (!live) return;
        setPresets(builtIn());
        notify.info(D.presetsFailed);
      });
    Promise.resolve()
      .then(() => startApi.library())
      .then((r) => {
        if (!live) return;
        setLibrary(r?.items ?? []);
        setCanManageLibrary(!!r?.can_manage);
      })
      .catch(() => {
        if (!live) return;
        setLibraryFailed(true);
        setLibrary([]);
        notify.info(D.libraryFailed, { id: "rcs-library-load" });
      });
    return () => {
      live = false;
    };
  }, []);

  // A thumbnail of the picked image; PDFs show their name.
  useEffect(() => {
    if (!example || isPdfFile(example) || typeof URL.createObjectURL !== "function") {
      setExampleUrl(null);
      return;
    }
    const url = URL.createObjectURL(example);
    setExampleUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [example]);

  const copies = useMemo(() => templates.filter((t) => t.status !== "archived"), [templates]);
  const programmesOf = (t: ManagerTemplate) => t.bindings.map((b) => bindingLabel(dir, b));
  const shownCopies = useMemo(() => {
    const q = norm(query);
    if (!q || copies.length <= SEARCH_FROM) return copies;
    return copies.filter((t) => norm(t.name).includes(q) || t.bindings.some((b) => norm(bindingLabel(dir, b)).includes(q)));
  }, [copies, query, dir]);

  const v = name.trim();
  const taken = (n: string) => templates.some((t) => norm(t.name) === norm(n));
  const problem = !validName(v) ? D.nameRule : taken(v) ? D.nameTaken : null;

  /** Choose a start; suggest a name from it while the person hasn't typed one. */
  const choose = (next: string, suggested?: string) => {
    setFrom(next);
    if (nameTouched) return;
    const base = suggested ? (taken(suggested) ? copyName(suggested, taken) : suggested) : D.defaultName;
    setName(base.slice(0, 120));
    setError(null);
  };

  const pickedLabel = useMemo(() => {
    if (from === BLANK_FROM) return D.blankTitle;
    if (from.startsWith("template:")) return copies.find((t) => `template:${t.id}` === from)?.name ?? "";
    if (from.startsWith("library:")) return library?.find((i) => `library:${i.id}` === from)?.name ?? "";
    return presets?.find((p) => p.from === from)?.title ?? "";
  }, [from, copies, library, presets]);
  const startingLabel = willBuild ? B.startingLabel : pickedLabel;

  /** True when the example is stored with the template (AI can then read it). */
  const uploadExample = async (created: WireDetail, file: File): Promise<boolean> => {
    const id = notify.loading(D.example.uploading);
    try {
      const ref = await startApi.uploadReference(created.id, file);
      studioSession.prime(created.id, file, file.name, ref?.asset_id ?? null);
      notify.done(id, D.example.uploaded);
      return ref?.asset_id != null;
    } catch (e) {
      // The card exists: open it anyway, with the example on this device only.
      studioSession.prime(created.id, file, file.name, null);
      notify.dismiss(id);
      notify.error(D.example.uploadFailed, { detail: toStudioError(e).message });
      return false;
    }
  };

  /** Build the new card from its example; the draft that comes back is what the Studio opens. */
  const buildFromExample = async (created: WireDetail): Promise<WireDetail> => {
    setBuildingId(created.id);
    try {
      const r = await runBuild(created.id);
      const provider = providerName(r.provider);
      studioSession.setAiBuild(created.id, { built: r.built, check: r.check, provider, model: r.model, ms: r.ms });
      // The Studio opens next: these toasts show in its container, not the manager's.
      carryToast(() => notify.success(B.created(provider)));
      return { ...created, draft: r.definition, etag: r.draft_etag || created.etag, draft_dirty: true };
    } catch (e) {
      if (isAborted(e)) {
        studioSession.setAiBuildFailed(created.id, B.stoppedShort);
        carryToast(() => notify.info(B.stopped));
      } else {
        const { message, detail } = buildErrorText(e);
        studioSession.setAiBuildFailed(created.id, detail ? `${message}. ${detail}` : message);
        carryToast(() => notify.error(message, { detail: detail ? `${detail} ${B.failedKept}` : B.failedKept }));
      }
      return created;
    } finally {
      setBuildingId(null);
    }
  };

  const create = async () => {
    if (problem || busy) return;
    setBusy(true);
    setError(null);
    let created: WireDetail;
    try {
      created = await managerApi.create({ from, name: v });
    } catch (e) {
      const err = toStudioError(e);
      const msg = err.code === "NAME_TAKEN" ? D.nameTaken : err.message;
      setError(msg);
      notify.error(msg, err.code === "NAME_TAKEN" ? {} : { actionLabel: M.errors.retry, onAction: () => void create() });
      setBusy(false);
      return;
    }
    notify.success(M.toasts.created(v));
    if (example) {
      const build = willBuild;
      const stored = await uploadExample(created, example);
      if (build && stored) created = await buildFromExample(created);
      else if (build) studioSession.setAiBuildFailed(created.id, B.noExample);
    }
    onCreated(created);
    // Still here a moment later (no page change): the build's toasts show now.
    setTimeout(() => {
      if (mounted.current) flushCarriedToasts();
    }, 400);
  };

  const pickExample = (f: File) => {
    setExample(f);
    notify.info(D.example.added(f.name));
  };

  const removeLibraryItem = async (item: LibraryItem) => {
    try {
      await startApi.removeLibrary(item.id);
      setLibrary((list) => (list ?? []).filter((x) => x.id !== item.id));
      if (from === `library:${item.id}`) choose("preset:cambridge");
      notify.success(M.library.removed(item.name));
      return true;
    } catch (e) {
      notify.error(M.library.removeFailed(item.name), { detail: toStudioError(e).message, actionLabel: M.errors.retry, onAction: () => void removeLibraryItem(item) });
      return false;
    }
  };

  const libraryMenu = (item: LibraryItem): StartCardMenu | undefined =>
    canManageLibrary
      ? {
          label: M.library.more(item.name),
          onEdit: () => setEditing(item),
          onRemove: () => removeLibraryItem(item),
        }
      : undefined;

  const libraryCount = library?.length ?? 0;

  return (
    <StudioDialog label={D.title} onClose={busy ? () => undefined : onClose} className="rcs-newcard">
      <header className="rcs-newcard-head">
        <h2>{D.title}</h2>
        <p className="rcs-hint">{D.subtitle}</p>
      </header>

      {buildingId != null ? (
        <div className="rcs-newcard-body" aria-busy="true">
          <div className="rcs-newcard-building">
            {progress ? <BuildProgress progress={progress} /> : null}
            {exampleUrl ? <img src={exampleUrl} alt={D.example.title} className="rcs-newcard-building-img" /> : null}
          </div>
        </div>
      ) : null}
      <div className="rcs-newcard-body" aria-busy={!presets || library == null} style={buildingId != null ? { display: "none" } : undefined}>
        {copies.length ? (
          <section className="rcs-ssec" aria-labelledby="rcs-ssec-school">
            <div className="rcs-ssec-head">
              <h3 id="rcs-ssec-school">{D.sections.school}</h3>
              <span className="rcs-pill mute">{D.count(copies.length)}</span>
              <span className="grow" />
              {copies.length > SEARCH_FROM ? (
                <div className="rcs-search" role="search">
                  <Search size={14} aria-hidden="true" />
                  <input type="search" aria-label={D.search} placeholder={D.searchPlaceholder} value={query} onChange={(e) => setQuery(e.target.value)} />
                  {query ? (
                    <button type="button" aria-label={D.clearSearch} onClick={() => setQuery("")}>
                      <X size={13} aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
            <p className="rcs-hint">{D.sections.schoolHint}</p>
            {shownCopies.length ? (
              <div className="rcs-starts auto">
                {shownCopies.map((t) => {
                  const st = statusOf(t);
                  const progs = programmesOf(t);
                  return (
                    <StartCard
                      key={t.id}
                      selected={from === `template:${t.id}`}
                      disabled={busy}
                      onSelect={() => choose(`template:${t.id}`, t.name)}
                      title={t.name}
                      thumb={{ id: t.id, def: t.thumbnailDef, stamp: t.draftUpdatedAt ?? t.updatedAt }}
                      meta={
                        <>
                          <span className={`rcs-pill ${st.tone}`}>{st.text}</span>
                          <span>{D.usedBy(progs.length)}</span>
                        </>
                      }
                      tags={progs}
                    />
                  );
                })}
              </div>
            ) : (
              <p className="rcs-hint" role="status">
                {D.noMatch(query.trim())}
              </p>
            )}
          </section>
        ) : null}

        {library == null || libraryCount ? (
          <section className="rcs-ssec" aria-labelledby="rcs-ssec-library" aria-busy={library == null}>
            <div className="rcs-ssec-head">
              <h3 id="rcs-ssec-library">
                {D.sections.library} <InfoTip term="shared_library" />
              </h3>
              {libraryCount ? <span className="rcs-pill mute">{D.count(libraryCount)}</span> : null}
            </div>
            <p className="rcs-hint">{D.sections.libraryHint}</p>
            {library == null ? (
              showLibrarySkeleton ? (
                <div className="rcs-starts auto" aria-hidden="true" data-testid="library-skeleton">
                  <StartCardSkeleton />
                  <StartCardSkeleton />
                  <StartCardSkeleton />
                </div>
              ) : (
                <div style={{ minHeight: 120 }} />
              )
            ) : (
              <div className="rcs-starts auto">
                {library.map((item) => (
                  <StartCard
                    key={item.id}
                    selected={from === `library:${item.id}`}
                    disabled={busy}
                    onSelect={() => choose(`library:${item.id}`, item.name)}
                    title={item.name}
                    hint={item.description ?? ""}
                    thumb={{ id: 0, def: item.definition, stamp: null }}
                    meta={
                      <>
                        {item.source_school ? <span>{D.fromSchool(item.source_school)}</span> : null}
                        <span className="rcs-pill mute">{D.libraryVersion(item.version)}</span>
                      </>
                    }
                    tags={item.tags}
                    menu={libraryMenu(item)}
                  />
                ))}
              </div>
            )}
            <span className="sr-only" role="status" aria-live="polite">
              {library == null ? D.loading : ""}
            </span>
          </section>
        ) : null}

        <section className="rcs-ssec" aria-labelledby="rcs-ssec-presets" aria-busy={!presets}>
          <div className="rcs-ssec-head">
            <h3 id="rcs-ssec-presets">{D.sections.presets}</h3>
          </div>
          <p className="rcs-hint">{D.sections.presetsHint}</p>
          {presets ? (
            <div className="rcs-starts auto">
              {presets.map((o) => (
                <StartCard
                  key={o.from}
                  selected={from === o.from}
                  disabled={busy}
                  onSelect={() => choose(o.from)}
                  title={o.title}
                  hint={o.hint}
                  thumb={o.def ? { id: 0, def: o.def, stamp: null } : null}
                  tags={o.tags}
                />
              ))}
            </div>
          ) : showPresetSkeleton ? (
            <div className="rcs-starts auto" aria-hidden="true" data-testid="presets-skeleton">
              <StartCardSkeleton />
              <StartCardSkeleton />
              <StartCardSkeleton />
            </div>
          ) : (
            <div style={{ minHeight: 248 }} />
          )}
          <span className="sr-only" role="status" aria-live="polite">
            {presets ? "" : D.loading}
          </span>
        </section>

        <section className="rcs-ssec" aria-labelledby="rcs-ssec-blank">
          <div className="rcs-ssec-head">
            <h3 id="rcs-ssec-blank">{D.sections.blank}</h3>
          </div>
          <div className="rcs-starts auto">
            <StartCard
              className="blank"
              selected={from === BLANK_FROM}
              disabled={busy}
              onSelect={() => choose(BLANK_FROM)}
              title={D.blankTitle}
              hint={D.blankHint}
              thumb={blank ? { id: 0, def: blank, stamp: null } : null}
              tags={D.blankTags}
            />
          </div>
        </section>

        <section className="rcs-ssec rcs-newcard-example" aria-labelledby="rcs-ssec-example">
          <div className="rcs-ssec-head">
            <h3 id="rcs-ssec-example">
              {D.example.title} <InfoTip term="reference_example" />
            </h3>
            <span className="rcs-pill mute">{D.example.optional}</span>
          </div>
          <p className="rcs-hint">{D.example.text}</p>
          {example ? (
            <ReferenceFileTile url={exampleUrl} name={example.name} pdf={isPdfFile(example)} pdfLabel={D.example.pdf} note={D.example.rules}>
              <Btn
                size="sm"
                variant="ghost"
                aria-label={D.example.remove}
                title={D.example.remove}
                disabled={busy}
                onClick={() => {
                  setExample(null);
                  notify.info(D.example.removed);
                }}
              >
                <X size={14} aria-hidden="true" />
              </Btn>
            </ReferenceFileTile>
          ) : (
            <ReferenceDrop
              onPick={pickExample}
              title={D.example.drop}
              hint={D.example.rules}
              chooseLabel={D.example.choose}
              messages={{ wrongType: D.example.wrongType, tooBig: D.example.tooBig }}
              disabled={busy}
            />
          )}
          {aiOffered ? (
            <div className="rcs-aiopt-wrap">
              <button
                type="button"
                className="rcs-aiopt"
                aria-pressed={aiPick}
                disabled={busy}
                onClick={() => {
                  setAiPick((on) => !on);
                  notify.info(aiPick ? B.optionOff : B.optionOn);
                }}
              >
                <span className="ic" aria-hidden="true">
                  <Wand2 size={16} />
                </span>
                <span className="tx">
                  <b>{B.option}</b>
                  <span>{B.optionHint}</span>
                  {pickedLabel ? <small>{B.optionFallback(pickedLabel)}</small> : null}
                </span>
                <span className="ck" aria-hidden="true">
                  {aiPick ? <Check size={13} /> : null}
                </span>
              </button>
              <InfoTip term="ai_build" />
            </div>
          ) : null}
        </section>
      </div>

      <footer className="rcs-newcard-foot">
        <label className="rcs-field" htmlFor="rcs-new-card-name">
          <span>
            {D.nameLabel}
            {startingLabel ? <span className="rcs-hint"> · {D.startingFrom(startingLabel)}</span> : null}
          </span>
          <input
            id="rcs-new-card-name"
            type="text"
            value={name}
            maxLength={140}
            aria-invalid={!!problem || !!error}
            aria-describedby="rcs-new-card-name-err"
            onChange={(e) => {
              setName(e.target.value);
              setNameTouched(true);
              setError(null);
            }}
            onKeyDown={(e) => e.key === "Enter" && void create()}
          />
          <span id="rcs-new-card-name-err" className="err" aria-live="polite">
            {error || problem || ""}
          </span>
        </label>
        <div className="rcs-row justify-end pb-5">
          {buildingId != null ? (
            <Btn variant="ghost" onClick={cancelBuild}>
              {B.cancel}
            </Btn>
          ) : (
            <Btn variant="ghost" onClick={onClose} disabled={busy}>
              {D.cancel}
            </Btn>
          )}
          <Btn variant="pri" onClick={() => void create()} disabled={busy || !!problem}>
            {busy ? (
              <>
                <Loader2 size={14} className="animate-spin" aria-hidden="true" /> {D.creating}
              </>
            ) : (
              D.create
            )}
          </Btn>
        </div>
      </footer>

      {editing ? (
        <LibraryItemDialog
          mode={{ kind: "edit", item: editing }}
          onClose={() => setEditing(null)}
          onDone={(item) => {
            setLibrary((list) => (list ?? []).map((x) => (x.id === item.id ? item : x)));
            setEditing(null);
          }}
        />
      ) : null}
    </StudioDialog>
  );
}
