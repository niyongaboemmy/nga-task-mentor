/**
 * One template in the manager: live thumbnail, status (flips with a
 * cross-fade when it changed since the manager last showed it, e.g. after
 * a publish in the Studio), the programmes that use it, who edited it
 * when, and Open / Duplicate / History / Where used / Archive or Restore,
 * plus Publish to library for library managers.
 */
import { useEffect, useState } from "react";
import { Archive, ArchiveRestore, Copy, History, Library, Loader2, MapPin } from "lucide-react";
import { toStudioError } from "../api/errors";
import { Btn } from "../ui/controls";
import { FadeIn } from "../ui/motion";
import { notify } from "../ui/notify";
import { useRelativeTime } from "../hooks/useRelativeTime";
import type { ManagerCardAction, ManagerContext } from "../shell/managerRegistry";
import { managerApi, toManagerTemplate } from "./api";
import { bindingLabel } from "./bindingsFlow";
import type { Directory } from "./directory";
import { openBindings, openVersions } from "./overlays";
import StatusPill from "./StatusPill";
import { asSummary, copyName, statusOf } from "./helpers";
import TemplateThumb from "./TemplateThumb";
import type { ManagerTemplate, TemplateBinding } from "./types";
import { MANAGER_STRINGS as M } from "./strings";

/** Status the manager last showed per template, so a change can be animated. */
const lastSeen = new Map<number, ManagerTemplate>();

export interface TemplateCardProps {
  t: ManagerTemplate;
  index: number;
  templates: ManagerTemplate[];
  dir: Directory | null;
  ctx: ManagerContext;
  /** Registered extra actions (other features), shown after the built-in ones. */
  extra: ManagerCardAction[];
  onOpen: (t: ManagerTemplate) => void;
  /** Replace (or with null, drop) this template in the list. */
  onChanged: (next: ManagerTemplate | null) => void;
  /** Why the draft can't be replaced right now (unsaved Studio edits), or null. */
  restoreGuard: (id: number) => string | null;
  /** Shown for library managers on templates with a live version. */
  onPublishLibrary?: (t: ManagerTemplate) => void;
}

export default function TemplateCard({ t, index, templates, dir, ctx, extra, onOpen, onChanged, restoreGuard, onPublishLibrary }: TemplateCardProps) {
  const edited = useRelativeTime(t.draftUpdatedAt ?? t.updatedAt);
  const [busy, setBusy] = useState<"dup" | "arch" | null>(null);
  const [shown, setShown] = useState<ManagerTemplate>(() => lastSeen.get(t.id) ?? t);

  useEffect(() => {
    // Flip on the next frame so the pill animates from what was seen last.
    const id = requestAnimationFrame(() => setShown(t));
    lastSeen.set(t.id, t);
    return () => cancelAnimationFrame(id);
  }, [t]);

  const taken = (n: string) => templates.some((x) => x.name.trim().toLowerCase() === n.trim().toLowerCase());

  const duplicate = async () => {
    setBusy("dup");
    try {
      const created = await managerApi.create({ from: `template:${t.id}`, name: copyName(t.name, taken) });
      ctx.reload();
      notify.success(M.toasts.duplicated(t.name), {
        undo: async () => {
          try {
            await managerApi.archive(created.id);
            ctx.reload();
            notify.info(M.toasts.undone);
          } catch (e) {
            notify.error(M.toasts.undoFailed, { detail: toStudioError(e).message });
          }
        },
      });
    } catch (e) {
      const err = toStudioError(e);
      notify.error(M.toasts.duplicateFailed(t.name), { detail: err.message, actionLabel: M.errors.retry, onAction: () => void duplicate() });
    } finally {
      setBusy(null);
    }
  };

  const archive = async () => {
    setBusy("arch");
    try {
      const d = await managerApi.archive(t.id);
      const removed: TemplateBinding[] = d.removed_bindings ?? t.bindings;
      onChanged({ ...toManagerTemplate(d), thumbnailDef: t.thumbnailDef ?? d.draft ?? d.live?.definition ?? null });
      ctx.reload();
      notify.success(M.toasts.archived(t.name), {
        undo: async () => {
          try {
            const back = await managerApi.unarchive(t.id, removed);
            onChanged({ ...toManagerTemplate(back), thumbnailDef: t.thumbnailDef });
            ctx.reload();
            notify.info(M.toasts.undone);
          } catch (e) {
            notify.error(M.toasts.undoFailed, { detail: toStudioError(e).message });
          }
        },
      });
    } catch (e) {
      const err = toStudioError(e);
      const cycles = (err.details as { cycles?: unknown[] } | undefined)?.cycles;
      const detail = err.code === "IN_USE_BY_OPEN_CYCLE" ? M.toasts.inUse(Array.isArray(cycles) ? cycles.length : 1) : err.message;
      notify.error(M.toasts.archiveFailed(t.name), err.code === "IN_USE_BY_OPEN_CYCLE" ? { detail } : { detail, actionLabel: M.errors.retry, onAction: () => void archive() });
    } finally {
      setBusy(null);
    }
  };

  const unarchive = async () => {
    setBusy("arch");
    try {
      const d = await managerApi.unarchive(t.id);
      onChanged({ ...toManagerTemplate(d), thumbnailDef: t.thumbnailDef ?? d.draft ?? null });
      ctx.reload();
      notify.success(M.toasts.unarchived(t.name), {
        undo: async () => {
          try {
            await managerApi.archive(t.id);
            ctx.reload();
            notify.info(M.toasts.undone);
          } catch (e) {
            notify.error(M.toasts.undoFailed, { detail: toStudioError(e).message });
          }
        },
      });
    } catch (e) {
      notify.error(M.toasts.unarchiveFailed(t.name), { detail: toStudioError(e).message, actionLabel: M.errors.retry, onAction: () => void unarchive() });
    } finally {
      setBusy(null);
    }
  };

  const archived = t.status === "archived";
  const summary = asSummary(t);
  return (
    <FadeIn rise={6} index={index} className="h-full">
      <article className="rcs-tcard h-full" aria-label={`${t.name}, ${statusOf(t).text}`} style={{ opacity: archived ? 0.8 : undefined }}>
        <TemplateThumb id={t.id} def={t.thumbnailDef} stamp={t.draftUpdatedAt ?? t.updatedAt} />
        <div className="tb">
          <div className="rcs-row items-start">
            <h3 className="grow break-words">{t.name}</h3>
            <StatusPill status={shown.status} liveVersion={shown.liveVersion} dirty={shown.dirty} info={index === 0} />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {t.bindings.length ? (
              t.bindings.map((b) => (
                <span key={`${b.scope}:${b.scope_id}:${b.card_kind}`} className="rcs-pill mute">
                  {bindingLabel(dir, b)}
                </span>
              ))
            ) : (
              <span className="rcs-hint">{M.card.notUsed}</span>
            )}
          </div>
          {edited ? <span className="rcs-hint">{M.card.edited(edited === "just now" ? edited : `${edited} ago`, t.draftUpdatedByName)}</span> : null}
          <div className="rcs-row">
            <Btn size="sm" variant="pri" onClick={() => onOpen(t)}>
              {M.card.open}
            </Btn>
            {ctx.canManage && !archived ? (
              <Btn size="sm" onClick={() => void duplicate()} disabled={!!busy} aria-busy={busy === "dup"}>
                {busy === "dup" ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                {busy === "dup" ? M.card.duplicating : M.card.duplicate}
              </Btn>
            ) : null}
            <Btn
              size="sm"
              variant="ghost"
              onClick={() => openVersions({ templateId: t.id, name: t.name, canManage: ctx.canManage, guard: () => restoreGuard(t.id), onDraftReplaced: () => ctx.reload() })}
            >
              <History size={13} aria-hidden="true" /> {M.card.history(t.liveVersion ?? 0)}
            </Btn>
            {ctx.canManage && !archived ? (
              <Btn size="sm" variant="ghost" onClick={() => openBindings(t.id, () => ctx.reload())}>
                <MapPin size={13} aria-hidden="true" /> {M.card.whereUsed}
              </Btn>
            ) : null}
            {ctx.canManage ? (
              <Btn size="sm" variant="ghost" onClick={() => void (archived ? unarchive() : archive())} disabled={!!busy} aria-busy={busy === "arch"}>
                {busy === "arch" ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : archived ? <ArchiveRestore size={13} aria-hidden="true" /> : <Archive size={13} aria-hidden="true" />}
                {busy === "arch" ? (archived ? M.card.restoring : M.card.archiving) : archived ? M.card.restore : M.card.archive}
              </Btn>
            ) : null}
            {onPublishLibrary && !archived && t.liveVersion ? (
              <Btn size="sm" variant="ghost" onClick={() => onPublishLibrary(t)}>
                <Library size={13} aria-hidden="true" /> {M.library.publish}
              </Btn>
            ) : null}
            {extra
              .filter((a) => !a.when || a.when(summary, ctx))
              .map((a) => (
                <Btn key={a.id} size="sm" variant="ghost" onClick={() => void a.run(summary, ctx)}>
                  {a.label(summary)}
                </Btn>
              ))}
          </div>
        </div>
      </article>
    </FadeIn>
  );
}
