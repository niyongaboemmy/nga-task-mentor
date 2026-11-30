/**
 * One selectable starting card in the New card dialog: a live preview, the
 * title, a short hint, a meta line and tags. Library cards can carry a small
 * overflow menu (rename / remove) for library managers; it sits beside the
 * card button, never inside it.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Loader2, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import type { TemplateDefinition } from "../../../vendor/report-card-engine";
import TemplateThumb from "./TemplateThumb";
import { MANAGER_STRINGS as M } from "./strings";

export interface StartCardMenu {
  label: string;
  onEdit: () => void;
  /** Resolves true when removed. */
  onRemove: () => Promise<boolean>;
}

export interface StartCardProps {
  selected: boolean;
  disabled?: boolean;
  onSelect: () => void;
  title: string;
  hint?: string;
  thumb: { id: number; def: TemplateDefinition | null; stamp: string | null } | null;
  meta?: ReactNode;
  tags?: readonly string[];
  menu?: StartCardMenu;
  className?: string;
}

const MAX_TAGS = 4;

function CardMenu({ menu }: { menu: StartCardMenu }) {
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [removing, setRemoving] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) {
        setOpen(false);
        setConfirm(false);
      }
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);

  const close = () => {
    setOpen(false);
    setConfirm(false);
  };

  return (
    <div
      ref={box}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          close();
        }
      }}
    >
      <button type="button" className="rcs-start-more" aria-label={menu.label} title={menu.label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <MoreHorizontal size={15} aria-hidden="true" />
      </button>
      {open ? (
        <div className="rcs-start-menu" role="menu" aria-label={menu.label}>
          {confirm ? (
            <>
              <p>{M.library.removeNote}</p>
              <button
                type="button"
                role="menuitem"
                className="bad"
                disabled={removing}
                onClick={async () => {
                  setRemoving(true);
                  const ok = await menu.onRemove();
                  setRemoving(false);
                  if (ok) close();
                }}
              >
                {removing ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Trash2 size={14} aria-hidden="true" />}
                {removing ? M.library.removing : M.library.removeConfirm}
              </button>
              <button type="button" role="menuitem" onClick={() => setConfirm(false)} disabled={removing}>
                {M.library.cancel}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  close();
                  menu.onEdit();
                }}
              >
                <Pencil size={14} aria-hidden="true" /> {M.library.edit}
              </button>
              <button type="button" role="menuitem" className="bad" onClick={() => setConfirm(true)}>
                <Trash2 size={14} aria-hidden="true" /> {M.library.remove}
              </button>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}

export function StartCard({ selected, disabled, onSelect, title, hint, thumb, meta, tags = [], menu, className = "" }: StartCardProps) {
  const shown = tags.slice(0, MAX_TAGS);
  const more = tags.length - shown.length;
  return (
    <div className="rcs-start-wrap">
      <button type="button" className={`rcs-start ${className}`.trim()} aria-pressed={selected} onClick={onSelect} disabled={disabled}>
        <span className="rcs-start-preview">
          {thumb?.def || (thumb && thumb.id) ? <TemplateThumb id={thumb.id} def={thumb.def} stamp={thumb.stamp} /> : null}
          {selected ? (
            <span className="rcs-start-check" aria-hidden="true">
              <Check size={14} strokeWidth={3} />
            </span>
          ) : null}
        </span>
        <span className="rcs-start-body">
          <span className="rcs-start-title">{title}</span>
          {hint ? <span className="rcs-start-hint">{hint}</span> : null}
          {meta ? <span className="rcs-start-meta">{meta}</span> : null}
          {shown.length ? (
            <span className="rcs-start-tags">
              {shown.map((t, i) => (
                <span key={`${t}:${i}`}>{t}</span>
              ))}
              {more > 0 ? <span>+{more}</span> : null}
            </span>
          ) : null}
          {selected ? <span className="sr-only">{M.newDialog.selected}</span> : null}
        </span>
      </button>
      {menu ? <CardMenu menu={menu} /> : null}
    </div>
  );
}

/** Placeholder card while a section loads. */
export function StartCardSkeleton() {
  return (
    <div className="rcs-start-skel">
      <div />
      <div>
        <i style={{ width: "60%" }} />
        <i style={{ width: "85%" }} />
        <i style={{ width: "40%" }} />
      </div>
    </div>
  );
}
