/**
 * Small Studio controls on the rcs-* styles: segmented control, icon button,
 * pill, badge, key cap and toggle. Every button is rounded-full.
 */
import type { ButtonHTMLAttributes, ReactNode } from "react";
import Tooltip from "../../../components/ui/Tooltip";

export interface SegOption<V extends string> {
  value: V;
  label: ReactNode;
  title?: string;
}

export function Seg<V extends string>({ value, options, onChange, label, small, id }: { value: V; options: SegOption<V>[]; onChange: (v: V) => void; label: string; small?: boolean; id?: string }) {
  return (
    <div className={`rcs-seg${small ? " sm" : ""}`} role="group" aria-label={label} id={id}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} title={o.title} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function IconButton({ label, children, badge, badgeBad, className = "", tooltip = true, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; badge?: number; badgeBad?: boolean; tooltip?: boolean }) {
  const btn = (
    <button type="button" aria-label={label} className={`rcs-ico ${className}`} {...rest}>
      {children}
      {badge ? <span className={`rcs-badge${badgeBad ? " bad" : ""}`}>{badge}</span> : null}
    </button>
  );
  return tooltip && !rest.disabled ? <Tooltip label={label} side="bottom">{btn}</Tooltip> : btn;
}

export function Btn({ variant, size, block, className = "", children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "pri" | "ghost"; size?: "sm"; block?: boolean }) {
  return (
    <button type="button" className={["rcs-btn", variant, size, block ? "block" : "", className].filter(Boolean).join(" ")} {...rest}>
      {children}
    </button>
  );
}

export function Pill({ tone, children, title }: { tone?: "ok" | "warn" | "bad" | "mute"; children: ReactNode; title?: string }) {
  return (
    <span className={`rcs-pill${tone ? ` ${tone}` : ""}`} title={title}>
      {children}
    </span>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <span className="rcs-kbd">{children}</span>;
}

export function Toggle({ id, label, checked, onChange }: { id: string; label: ReactNode; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="rcs-tog" htmlFor={id}>
      <span>{label}</span>
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}
