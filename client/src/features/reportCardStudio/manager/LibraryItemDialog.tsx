/**
 * Publish a template's live version to the shared library, or edit a
 * library card's name, description and tags. Same rules as the server
 * (name 3-120, description up to 300, up to 6 tags of up to 24 characters).
 */
import { useState } from "react";
import { Loader2, X } from "lucide-react";
import { toStudioError } from "../api/errors";
import StudioDialog from "../ui/StudioDialog";
import InfoTip from "../ui/InfoTip";
import { Btn } from "../ui/controls";
import { notify } from "../ui/notify";
import { startApi } from "./api";
import TemplateThumb from "./TemplateThumb";
import { LIBRARY_DESCRIPTION_MAX, LIBRARY_TAGS_MAX, LIBRARY_TAG_LEN, libraryFormProblems } from "./libraryForm";
import type { LibraryItem, ManagerTemplate } from "./types";
import { MANAGER_STRINGS as M } from "./strings";

const L = M.library;
export type LibraryDialogMode = { kind: "publish"; template: ManagerTemplate } | { kind: "edit"; item: LibraryItem };

export default function LibraryItemDialog({ mode, onClose, onDone }: { mode: LibraryDialogMode; onClose: () => void; onDone: (item: LibraryItem) => void }) {
  const start = mode.kind === "edit" ? mode.item : null;
  const tpl = mode.kind === "publish" ? mode.template : null;
  const [name, setName] = useState(start?.name ?? tpl?.name ?? "");
  const [description, setDescription] = useState(start?.description ?? "");
  const [tags, setTags] = useState<string[]>(start?.tags ?? []);
  const [tag, setTag] = useState("");
  const [tagError, setTagError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const notLive = !!tpl && !tpl.liveVersion;
  const problems = libraryFormProblems({ name, description, tags });
  const invalid = !!(problems.name || problems.description || problems.tags);
  const title = mode.kind === "publish" ? L.publishTitle(mode.template.name) : L.editTitle(mode.item.name);

  const addTag = (raw: string) => {
    const t = raw.trim().replace(/,+$/, "").trim();
    if (!t) return;
    if (t.length > LIBRARY_TAG_LEN) return setTagError(L.tagTooLong(LIBRARY_TAG_LEN));
    if (tags.length >= LIBRARY_TAGS_MAX) return setTagError(L.tooManyTags(LIBRARY_TAGS_MAX));
    if (tags.some((x) => x.toLowerCase() === t.toLowerCase())) return setTagError(L.tagDuplicate);
    setTags([...tags, t]);
    setTag("");
    setTagError(null);
  };

  const submit = async () => {
    if (busy || invalid || notLive) return;
    // A tag still being typed counts.
    const allTags = tag.trim() && tags.length < LIBRARY_TAGS_MAX && tag.trim().length <= LIBRARY_TAG_LEN ? [...tags, tag.trim()] : tags;
    const body = { name: name.trim(), description: description.trim(), tags: allTags };
    setBusy(true);
    setError(null);
    try {
      if (mode.kind === "publish") {
        const item = await startApi.publishToLibrary({ template_id: mode.template.id, ...body });
        notify.success(L.published(item.name || body.name));
        onDone(item);
      } else {
        const item = await startApi.updateLibrary(mode.item.id, body);
        const next = item ?? { ...mode.item, ...body, description: body.description || null };
        notify.success(L.saved(next.name));
        onDone(next);
      }
    } catch (e) {
      const err = toStudioError(e);
      const msg = err.code === "NOT_PUBLISHED" ? L.notLive : err.message;
      setError(msg);
      notify.error(mode.kind === "publish" ? L.publishFailed(mode.template.name) : L.saveFailed, {
        detail: msg,
        ...(err.transient ? { actionLabel: M.errors.retry, onAction: () => void submit() } : {}),
      });
      setBusy(false);
    }
  };

  return (
    <StudioDialog label={title} onClose={busy ? () => undefined : onClose} wide>
      <div className="grid gap-1">
        <h2 className="flex items-center gap-2">
          {title} <InfoTip term="shared_library" />
        </h2>
        {mode.kind === "publish" ? <p className="rcs-hint">{L.publishText}</p> : null}
      </div>
      {tpl ? (
        <div className="grid gap-3 sm:grid-cols-[180px_minmax(0,1fr)]">
          <div className="overflow-hidden rounded-[14px] border border-[var(--line)]">
            <TemplateThumb id={tpl.id} def={tpl.thumbnailDef} stamp={tpl.draftUpdatedAt ?? tpl.updatedAt} />
          </div>
          <div className="grid content-start gap-1">
            <b>{tpl.name}</b>
            <span className={notLive ? "rcs6-err text-[var(--bad)]" : "rcs-hint"} role={notLive ? "alert" : undefined}>
              {notLive ? L.notLive : L.liveVersion(tpl.liveVersion ?? 0)}
            </span>
          </div>
        </div>
      ) : null}
      <label className="rcs-field" htmlFor="rcs-lib-name">
        <span>{L.nameLabel}</span>
        <input id="rcs-lib-name" type="text" value={name} maxLength={140} aria-invalid={!!problems.name} aria-describedby="rcs-lib-name-err" onChange={(e) => setName(e.target.value)} />
        <span id="rcs-lib-name-err" className="err" aria-live="polite">
          {problems.name ?? ""}
        </span>
      </label>
      <label className="rcs-field" htmlFor="rcs-lib-desc">
        <span>{L.descriptionLabel}</span>
        <textarea
          id="rcs-lib-desc"
          value={description}
          rows={3}
          maxLength={LIBRARY_DESCRIPTION_MAX + 50}
          placeholder={L.descriptionPlaceholder}
          aria-invalid={!!problems.description}
          aria-describedby="rcs-lib-desc-err"
          onChange={(e) => setDescription(e.target.value)}
        />
        <span id="rcs-lib-desc-err" className="err" aria-live="polite">
          {problems.description ?? `${description.trim().length} / ${LIBRARY_DESCRIPTION_MAX}`}
        </span>
      </label>
      <div className="rcs-field">
        <label htmlFor="rcs-lib-tag">{L.tagsLabel}</label>
        <div className="rcs-tags">
          {tags.map((t) => (
            <span key={t} className="rcs-tag">
              {t}
              <button type="button" aria-label={L.removeTag(t)} onClick={() => setTags(tags.filter((x) => x !== t))}>
                <X size={11} aria-hidden="true" />
              </button>
            </span>
          ))}
          <input
            id="rcs-lib-tag"
            type="text"
            value={tag}
            placeholder={tags.length < LIBRARY_TAGS_MAX ? L.tagPlaceholder : ""}
            disabled={tags.length >= LIBRARY_TAGS_MAX}
            aria-describedby="rcs-lib-tag-err"
            aria-invalid={!!tagError || !!problems.tags}
            onChange={(e) => {
              const val = e.target.value;
              if (val.endsWith(",")) addTag(val);
              else {
                setTag(val);
                setTagError(null);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addTag(tag);
              } else if (e.key === "Backspace" && !tag && tags.length) setTags(tags.slice(0, -1));
            }}
          />
        </div>
        <span id="rcs-lib-tag-err" className={tagError || problems.tags ? "err" : "rcs-hint"} aria-live="polite">
          {tagError ?? problems.tags ?? L.tagsHint(LIBRARY_TAGS_MAX, LIBRARY_TAG_LEN)}
        </span>
      </div>
      {error ? (
        <p className="rcs6-err text-[var(--bad)]" role="alert">
          {error}
        </p>
      ) : null}
      <div className="rcs-row justify-end">
        <Btn variant="ghost" onClick={onClose} disabled={busy}>
          {L.cancel}
        </Btn>
        <Btn variant="pri" onClick={() => void submit()} disabled={busy || invalid || notLive}>
          {busy ? (
            <>
              <Loader2 size={14} className="animate-spin" aria-hidden="true" /> {mode.kind === "publish" ? L.publishing : L.saving}
            </>
          ) : mode.kind === "publish" ? (
            L.submit
          ) : (
            L.save
          )}
        </Btn>
      </div>
    </StudioDialog>
  );
}
