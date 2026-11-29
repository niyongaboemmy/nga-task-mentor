import { useEffect, useState } from "react";
import { Check, Menu, MoreHorizontal, Monitor, Moon, Redo2, SlidersHorizontal, Sun, Undo2, ArrowLeft } from "lucide-react";
import { shallowEqual } from "react-redux";
import Tooltip from "../../../components/ui/Tooltip";
import { useStudio } from "../store/hooks";
import { overallSave } from "../store/selectors";
import { useRelativeTime } from "../hooks/useRelativeTime";
import type { ThemePreference } from "../hooks/useThemePreference";
import { useStudioActions } from "./actionsContext";
import { useSteps } from "./stepRegistry";
import { useLiveResult } from "./resultContext";
import InfoTip from "../ui/InfoTip";
import { Btn, IconButton, Kbd, Pill } from "../ui/controls";
import { PdfExportButton } from "../pdf";
import { STUDIO_STRINGS as T } from "../ui/strings";

const NAME_MIN = 3;
const NAME_MAX = 120;

function SaveStatus() {
  const save = useStudio((s) => overallSave(s), shallowEqual);
  const readOnly = useStudio((s) => s.readOnly);
  const ago = useRelativeTime(save.at);
  const actions = useStudioActions();
  if (readOnly) return <span className="rcs-saved">{T.save.readOnly}</span>;
  let text: string = T.save.savedJustNow;
  let tone = "";
  let dot: "spin" | "plain" | null = null;
  if (save.status === "saving") {
    text = T.save.saving;
    dot = "spin";
  } else if (save.status === "retrying") {
    text = T.save.retrying;
    tone = "warn";
  } else if (save.status === "offline") {
    text = T.save.offline;
    tone = "warn";
  } else if (save.status === "error") {
    text = T.save.error;
    tone = "bad";
  } else if (save.status === "conflict") {
    text = T.save.conflict;
    tone = "bad";
  } else if (ago) text = ago === "just now" ? T.save.savedJustNow : T.save.savedAgo(ago);
  const canRetry = save.status === "offline" || save.status === "error" || save.status === "retrying";
  return (
    <span className={`rcs-saved rcs-hide-1660 ${tone}`} role="status" aria-live="polite">
      {dot ? <span className="rcs-dot spin" aria-hidden="true" /> : save.status === "saved" || save.status === "idle" ? <Check size={13} aria-hidden="true" /> : null}
      {text}
      {canRetry ? (
        <button type="button" className="rcs-btn ghost sm" onClick={actions.retrySave}>
          {T.save.retryNow}
        </button>
      ) : null}
    </span>
  );
}

function NameField() {
  const name = useStudio((s) => s.doc?.name ?? "");
  const readOnly = useStudio((s) => s.readOnly);
  const actions = useStudioActions();
  const [value, setValue] = useState(name);
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setValue(name);
  }, [name, focused]);
  const v = value.trim();
  const error = v.length < NAME_MIN || v.length > NAME_MAX ? T.manager.nameRule : null;
  const commit = () => {
    setFocused(false);
    if (error || v === name) {
      setValue(name);
      return;
    }
    actions.edit(`${T.templateName}: ${v}`, (d) => {
      d.name = v;
    });
  };
  return (
    <input
      type="text"
      value={value}
      readOnly={readOnly}
      maxLength={NAME_MAX}
      aria-label={T.templateName}
      aria-invalid={focused && !!error}
      title={focused && error ? error : undefined}
      onFocus={() => setFocused(true)}
      onChange={(e) => setValue(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") {
          setValue(name);
          setFocused(false);
          (e.target as HTMLInputElement).blur();
        }
      }}
    />
  );
}

function StatusPill() {
  const t = useStudio((s) => s.template);
  if (!t) return null;
  const v = t.current_version ?? 0;
  if (t.status === "archived") return <Pill tone="mute">{T.status.archived}</Pill>;
  if (t.status === "draft" || !v) return <Pill tone="mute">{T.status.draft}</Pill>;
  return t.has_unpublished_edits ? <Pill tone="warn">{T.status.liveDirty(v)}</Pill> : <Pill tone="ok">{T.status.live(v)}</Pill>;
}

export default function TopBar({ themePref, onCycleTheme, onOpenMenu, menuOpen }: { themePref: ThemePreference; onCycleTheme: () => void; onOpenMenu: () => void; menuOpen: boolean }) {
  const actions = useStudioActions();
  const steps = useSteps();
  const step = useStudio((s) => s.step);
  const canUndo = useStudio((s) => s.history.length > 0 && !s.readOnly);
  const canRedo = useStudio((s) => s.future.length > 0 && !s.readOnly);
  const readOnly = useStudio((s) => s.readOnly);
  const schoolName = useStudio((s) => s.sample.school?.name);
  const state = useStudio((s) => s);
  const { suggestions } = useLiveResult();
  const nSugg = suggestions.length;
  const bad = suggestions.some((x) => x.level === "bad");
  const themeLabel = { auto: T.theme.auto, light: T.theme.light, dark: T.theme.dark }[themePref];
  const ThemeIcon = themePref === "auto" ? Monitor : themePref === "light" ? Sun : Moon;

  return (
    <header className="rcs-top">
      <IconButton label={T.openGuideAria} className="rcs-only-narrow" onClick={actions.openGuide}>
        <Menu size={16} aria-hidden="true" />
      </IconButton>
      <div className="rcs-brand rcs-hide-narrow">
        <span className="rcs-logo" aria-hidden="true">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="4" y="3" width="16" height="18" rx="2" />
            <path d="M8 8h8M8 12h8M8 16h5" />
          </svg>
        </span>
        <div>
          <b>{T.studioName}</b>
          <span>{schoolName || T.product}</span>
        </div>
      </div>
      <Tooltip label={T.backToTemplates} side="bottom">
        <button type="button" className="rcs-btn sm rcs-back" aria-label={T.backToTemplates} onClick={actions.goTemplates}>
          <ArrowLeft size={15} aria-hidden="true" />
          <span className="rcs-back-lbl">{T.templates}</span>
        </button>
      </Tooltip>
      <div className="rcs-name">
        <NameField />
        <span className="rcs-hide-narrow inline-flex items-center gap-1">
          <StatusPill />
          <InfoTip term="draft_live" />
        </span>
      </div>
      <ol className="rcs-steps" aria-label={T.steps}>
        {steps.map((s, i) => {
          const n = i + 1;
          const done = s.isDone ? s.isDone(state) : n < step;
          return (
            <li key={s.id}>
              <button type="button" aria-current={n === step ? "step" : undefined} className={done ? "done" : undefined} onClick={() => actions.goStep(n)} title={s.title}>
                <span className="n">{done ? <Check size={13} aria-hidden="true" /> : n}</span>
                <span className="lbl">{s.label}</span>
              </button>
            </li>
          );
        })}
      </ol>
      <div className="rcs-actions">
        <SaveStatus />
        <Tooltip label={T.theme.title(themeLabel)} side="bottom">
          <button type="button" className="rcs-btn sm rcs-hide-narrow" aria-label={T.theme.title(themeLabel)} onClick={onCycleTheme}>
            <ThemeIcon size={14} aria-hidden="true" />
            <span className="rcs-hide-1660">{themeLabel}</span>
          </button>
        </Tooltip>
        <IconButton label={T.undoHint} className="rcs-hide-narrow" disabled={!canUndo} onClick={actions.undo}>
          <Undo2 size={15} aria-hidden="true" />
        </IconButton>
        <IconButton label={T.redoHint} className="rcs-hide-narrow" disabled={!canRedo} onClick={actions.redo}>
          <Redo2 size={15} aria-hidden="true" />
        </IconButton>
        {/* The label text is hidden below 1,800 px, leaving only "⌘K": the aria-label keeps the name. */}
        <button type="button" className="rcs-btn rcs-hide-narrow" onClick={actions.openPalette} title={T.searchActions} aria-label={T.searchActions} aria-keyshortcuts="Meta+K Control+K">
          <span className="rcs-hide-1660">{T.searchActions}</span> <Kbd>⌘K</Kbd>
        </button>
        <IconButton label={T.openProperties} className="rcs-only-md rcs-hide-narrow" badge={nSugg || undefined} badgeBad={bad} onClick={actions.openProperties}>
          <SlidersHorizontal size={15} aria-hidden="true" />
        </IconButton>
        <IconButton label={T.more} className="rcs-only-narrow" aria-haspopup="menu" aria-expanded={menuOpen} badge={nSugg || undefined} badgeBad={bad} onClick={onOpenMenu} tooltip={false}>
          <MoreHorizontal size={16} aria-hidden="true" />
        </IconButton>
        <PdfExportButton className="rcs-hide-narrow" />
        <Btn variant="pri" onClick={actions.openPublish} disabled={readOnly}>
          {T.publish}
        </Btn>
      </div>
    </header>
  );
}
