/**
 * Version history drawer: every published version with its note, who and
 * when; pick two (or one and the draft) to see which areas changed; restore
 * a version as a draft change (never touches live) with Undo.
 */
import { useEffect, useMemo, useState } from "react";
import { History, Loader2, X } from "lucide-react";
import type { TemplateDefinition } from "../../../vendor/report-card-engine";
import { toStudioError } from "../api/errors";
import StudioPortal from "../ui/StudioPortal";
import InfoTip from "../ui/InfoTip";
import { Btn, IconButton, Pill, Toggle } from "../ui/controls";
import { FadeIn, PaneTransition, useMotionSafe } from "../ui/motion";
import { RowsSkeleton } from "../ui/skeletons";
import { notify } from "../ui/notify";
import { useDelayedFlag } from "../hooks/useDelayedFlag";
import { useRelativeTime } from "../hooks/useRelativeTime";
import { managerApi } from "./api";
import { diffAreas, type AreaChange } from "./versionDiff";
import type { VersionRow, WireDetail } from "./types";
import { MANAGER_STRINGS as M } from "./strings";
import { motion } from "framer-motion";

export interface VersionsDrawerProps {
  templateId: number;
  name: string;
  canManage: boolean;
  onClose: () => void;
  /** Draft etag to send with the restore, read when restoring (the Studio passes its own). */
  etag?: string | null | (() => string | null);
  /** Returns a reason when restoring must wait (e.g. unsaved Studio edits). */
  guard?: () => string | null;
  /** Runs before a restore (the Studio saves pending edits); false stops it. */
  beforeRestore?: () => Promise<boolean>;
  /** The draft was replaced by a restore or its Undo: the fresh template. */
  onDraftReplaced?: (detail: WireDetail) => void;
}

const versionCache = new Map<string, Promise<TemplateDefinition>>();
function versionDef(id: number, v: number): Promise<TemplateDefinition> {
  const key = `${id}:${v}`;
  let p = versionCache.get(key);
  if (!p) {
    p = managerApi.version(id, v).then((r) => r.definition);
    p.catch(() => versionCache.delete(key));
    versionCache.set(key, p);
  }
  return p;
}

function When({ iso }: { iso: string }) {
  const rel = useRelativeTime(iso);
  const date = iso ? new Date(iso) : null;
  return <span title={date ? date.toLocaleString() : undefined}>{rel ? (rel === "just now" ? rel : `${rel} ago`) : ""}</span>;
}

type Pick2 = number | "draft";

export default function VersionsDrawer({ templateId, name, canManage, onClose, etag, guard, beforeRestore, onDraftReplaced }: VersionsDrawerProps) {
  const m = useMotionSafe();
  const [versions, setVersions] = useState<VersionRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [picked, setPicked] = useState<Pick2[]>([]);
  const [withDraft, setWithDraft] = useState(false);
  const [restoring, setRestoring] = useState<number | null>(null);
  const [cmp, setCmp] = useState<{ status: "idle" | "loading" | "ready" | "error"; areas?: AreaChange[]; error?: string; key?: string }>({ status: "idle" });
  const loading = !versions && !error;
  const showSkeleton = useDelayedFlag(loading);
  const showCmpSkeleton = useDelayedFlag(cmp.status === "loading");

  useEffect(() => {
    let live = true;
    setError(null);
    managerApi
      .versions(templateId)
      .then((v) => live && setVersions([...v].sort((a, b) => b.version - a.version)))
      .catch((e) => {
        if (!live) return;
        const err = toStudioError(e);
        setError(err.message);
        notify.error(M.versions.loadError, { detail: err.message, actionLabel: M.errors.retry, onAction: () => setTick((n) => n + 1) });
      });
    return () => {
      live = false;
    };
  }, [templateId, tick]);

  // What to compare: two picked versions, or one picked version and the draft.
  const pair: [Pick2, Pick2] | null = useMemo(() => {
    if (withDraft && picked.length >= 1) return [picked[picked.length - 1], "draft"];
    if (picked.length === 2) {
      const [a, b] = [...picked].sort((x, y) => Number(x) - Number(y));
      return [a, b];
    }
    return null;
  }, [picked, withDraft]);

  useEffect(() => {
    if (!pair) {
      setCmp({ status: "idle" });
      return;
    }
    let live = true;
    const key = pair.join(">");
    setCmp((c) => ({ ...c, status: "loading", key }));
    const load = (p: Pick2) => (p === "draft" ? managerApi.get(templateId).then((d) => d.draft) : versionDef(templateId, p));
    Promise.all([load(pair[0]), load(pair[1])])
      .then(([a, b]) => live && setCmp({ status: "ready", areas: diffAreas(a, b), key }))
      .catch((e) => live && setCmp({ status: "error", error: toStudioError(e).message, key }));
    return () => {
      live = false;
    };
  }, [pair, templateId]);

  const togglePick = (v: number) =>
    setPicked((p) => {
      if (p.includes(v)) return p.filter((x) => x !== v);
      const max = withDraft ? 1 : 2;
      return [...p, v].slice(-max);
    });

  const restore = async (v: number) => {
    const blocked = guard?.();
    if (blocked) {
      notify.error(M.versions.restoreBlocked, { detail: blocked });
      return;
    }
    setRestoring(v);
    try {
      if (beforeRestore && !(await beforeRestore())) return;
      const res = await managerApi.restore(templateId, v, (typeof etag === "function" ? etag() : etag) ?? null);
      onDraftReplaced?.(res.detail);
      const prev = res.previous.definition;
      const undo = prev
        ? async () => {
            try {
              await managerApi.saveDraft(templateId, prev, res.etag || res.detail.etag);
              const fresh = await managerApi.get(templateId);
              onDraftReplaced?.(fresh);
              notify.info(M.toasts.undone);
            } catch (e) {
              notify.error(M.toasts.undoFailed, { detail: toStudioError(e).message, actionLabel: M.errors.retry, onAction: () => void undo?.() });
            }
          }
        : undefined;
      notify.success(M.versions.restored(v), { undo: undo ? () => void undo() : undefined });
    } catch (e) {
      const err = toStudioError(e);
      notify.error(M.versions.restoreFailed(v), { detail: err.message, actionLabel: M.errors.retry, onAction: () => void restore(v) });
    } finally {
      setRestoring(null);
    }
  };

  const label = (p: Pick2) => (p === "draft" ? M.versions.draftLabel : `v${p}`);

  return (
    <StudioPortal>
      <motion.div className="rcs-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={m.t(0.12)} onClick={restoring ? undefined : onClose} />
      <PaneTransition
        open
        side="right"
        label={M.versions.title(name)}
        className="rcs-drawer right rcs-pane !w-[min(440px,calc(100vw-20px))]"
        onKeyDown={(e) => {
          if (e.key === "Escape" && !restoring) {
            e.stopPropagation();
            onClose();
          }
        }}
      >
        <div className="rcs-ph flex items-start gap-2">
          <div className="grid min-w-0 flex-1 gap-0.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--accent-text)]">
              <History size={13} aria-hidden="true" /> {M.versions.eyebrow}
            </span>
            <h2 className="flex items-center gap-1.5 text-base font-semibold">
              {M.versions.title(name)} <InfoTip term="version" />
            </h2>
            <p className="rcs-hint">{M.versions.subtitle}</p>
          </div>
          <IconButton label={M.versions.close} onClick={onClose} autoFocus disabled={restoring != null}>
            <X size={16} aria-hidden="true" />
          </IconButton>
        </div>
        <div className="rcs-pb rcs-scroll grid content-start gap-3" aria-busy={loading}>
          {showSkeleton ? (
            <RowsSkeleton rows={5} />
          ) : loading ? (
            <div style={{ minHeight: 240 }} />
          ) : error ? (
            <div className="rcs-item" role="alert">
              <span className="st bad">!</span>
              <div>
                <b>{M.versions.loadError}</b>
                <small>{error}</small>
              </div>
              <Btn size="sm" onClick={() => setTick((n) => n + 1)}>
                {M.errors.retry}
              </Btn>
            </div>
          ) : !versions?.length ? (
            <p className="rcs-hint">{M.versions.empty}</p>
          ) : (
            <FadeIn className="grid gap-3">
              <div className="rcs-grp">
                <Toggle id={`rcs-vd-${templateId}`} label={M.versions.compareDraft} checked={withDraft} onChange={(on) => {
                  setWithDraft(on);
                  if (on) setPicked((p) => p.slice(-1));
                }} />
                <div className="rcs-item" aria-live="polite">
                  <span className="st info">≠</span>
                  <div>
                    <b>{pair ? M.versions.compareWith(label(pair[0]), label(pair[1])) : M.versions.compare}</b>
                    {!pair ? <small>{M.versions.compareHint}</small> : null}
                    {pair && cmp.status === "loading" ? (showCmpSkeleton ? <RowsSkeleton rows={2} /> : <small>{M.versions.comparing}</small>) : null}
                    {pair && cmp.status === "error" ? <small style={{ color: "var(--bad)" }}>{cmp.error || M.versions.compareFailed}</small> : null}
                    {pair && cmp.status === "ready" && cmp.areas ? (
                      cmp.areas.length ? (
                        <span className="mt-1 flex flex-wrap gap-1">
                          <small className="w-full">{M.versions.areas(cmp.areas.length)}</small>
                          {cmp.areas.map((a) => (
                            <span key={a.key} className="rcs-pill" title={`${a.changes}`}>
                              {a.label}
                            </span>
                          ))}
                        </span>
                      ) : (
                        <small>{M.versions.noDifference}</small>
                      )
                    ) : null}
                  </div>
                  {pair && cmp.status === "error" ? (
                    <Btn size="sm" onClick={() => setPicked((p) => [...p])}>
                      {M.errors.retry}
                    </Btn>
                  ) : (
                    <span />
                  )}
                </div>
              </div>
              <ul className="rcs-list" aria-label={M.versions.title(name)}>
                {versions.map((v) => (
                  <li key={v.id} className="rcs-item" style={{ gridTemplateColumns: "22px minmax(0,1fr) auto" }}>
                    <input type="checkbox" className="mt-1 h-4 w-4 accent-[var(--accent)]" aria-label={M.versions.selectVersion(v.version)} checked={picked.includes(v.version)} onChange={() => togglePick(v.version)} />
                    <div className="min-w-0">
                      <b className="flex items-center gap-1.5">
                        v{v.version} {v.live ? <Pill tone="ok">{M.versions.live}</Pill> : null}
                      </b>
                      <small className="truncate">{v.note || M.versions.noNote}</small>
                      <small>
                        <When iso={v.published_at} /> {M.versions.by(v.published_by_name)}
                      </small>
                    </div>
                    {canManage ? (
                      <Btn size="sm" onClick={() => void restore(v.version)} disabled={restoring != null} aria-label={M.versions.restore(v.version)}>
                        {restoring === v.version ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : null}
                        {restoring === v.version ? M.versions.restoring : M.versions.restore(v.version)}
                      </Btn>
                    ) : (
                      <span />
                    )}
                  </li>
                ))}
              </ul>
            </FadeIn>
          )}
        </div>
      </PaneTransition>
    </StudioPortal>
  );
}
