import { useEffect, useRef, useState } from "react";
import { FileDown, Loader2 } from "lucide-react";
import { IconButton } from "../ui/controls";
import StudioPortal from "../ui/StudioPortal";
import { usePdfExport } from "./usePdfExport";
import { PDF_EXPORT_STRINGS as S } from "./strings";

/** Top-bar PDF export: a small menu with "This card" and "Whole class". */
export default function PdfExportButton({ className = "" }: { className?: string }) {
  const { busy, run } = usePdfExport();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    ref.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const away = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const t = setTimeout(() => document.addEventListener("pointerdown", away), 0);
    return () => {
      clearTimeout(t);
      document.removeEventListener("pointerdown", away);
    };
  }, [open]);

  const pick = (scope: "card" | "class") => {
    setOpen(false);
    void run(scope);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      setOpen(false);
      return;
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>("button") || []);
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
  };

  return (
    <>
      <IconButton label={S.button} className={className} aria-haspopup="menu" aria-expanded={open} disabled={busy} onClick={() => setOpen((o) => !o)}>
        {busy ? <Loader2 size={15} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <FileDown size={15} aria-hidden="true" />}
      </IconButton>
      {open ? (
        <StudioPortal>
          <div ref={ref} className="rcs-menu" role="menu" aria-label={S.menuLabel} onKeyDown={onKeyDown}>
            <button type="button" role="menuitem" onClick={() => pick("card")}>
              {S.thisCard}
              <small>{S.thisCardHint}</small>
            </button>
            <button type="button" role="menuitem" onClick={() => pick("class")}>
              {S.wholeClass}
              <small>{S.wholeClassHint}</small>
            </button>
          </div>
        </StudioPortal>
      ) : null}
    </>
  );
}
