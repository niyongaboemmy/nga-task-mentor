/* eslint-disable react-refresh/only-export-components -- shared card pieces and their helpers belong together */
/**
 * Small pieces several blocks share: clickable rules (lines), the school
 * logo or crest placeholder, the QR code and signature cells.
 */
import { QR_SIZES, ROLE_LABELS } from "../../../vendor/report-card-engine";
import type { Theme } from "../../../vendor/report-card-engine";
import { qrPath } from "../../../features/reportCardStudio/ui/qr";
import type { BlockContext, CardSelection } from "./types";
import { CARD_STRINGS as S } from "./strings";

/** Line keys a selection can point at (theme fields behind each one). */
export type LineKey = "title_rule" | "header_rule" | "table" | "box";

export function lineClass(selection: CardSelection, key: LineKey): string {
  return selection.line === key ? " lnsel" : "";
}

/**
 * A rule the editor can click (data-line). Width 0 keeps an invisible
 * placeholder that only shows (dashed) while editing.
 */
export function Rule({ lineKey, width, style, color, selection }: { lineKey: LineKey; width: number; style: string; color: string; selection: CardSelection }) {
  if (!width) return <div className={`rl rl-off${lineClass(selection, lineKey)}`} data-line={lineKey} />;
  return <div className={`rl${lineClass(selection, lineKey)}`} data-line={lineKey} style={{ borderTop: `${width}px ${style} ${color || "var(--rule)"}` }} />;
}

export function Crest({ size = 64 }: { size?: number }) {
  return (
    <svg className="crest" width={size} height={size * 1.15} viewBox="0 0 100 115" aria-hidden="true">
      <path d="M50 3 L95 15 V55 C95 85 72 104 50 112 C28 104 5 85 5 55 V15 Z" fill="currentColor" />
      <path d="M50 14 L84 23 V55 C84 78 67 93 50 100 C33 93 16 78 16 55 V23 Z" fill="none" stroke="#9FB8D9" strokeWidth="3" />
      <path d="M50 32 C58 46 63 56 50 82 C37 56 42 46 50 32 Z" fill="#F4F7FB" />
    </svg>
  );
}

/** The school logo (uploaded) or the crest placeholder, both clickable (data-asset="logo"). */
export function Logo({ theme, size, maxWidth }: { theme: Theme; size: number; maxWidth?: number }) {
  if (theme.logo) return <img className="logo-img" data-asset="logo" src={theme.logo} alt={S.schoolLogo} style={{ height: theme.logo_height, maxWidth: maxWidth ? Math.min(maxWidth, theme.logo_max_width) : theme.logo_max_width }} />;
  return (
    <span className="logo-slot" data-asset="logo">
      <Crest size={Math.round((size * theme.logo_height) / 64)} />
    </span>
  );
}

/** A real QR code for `text`, `px` wide, black on white (2-module quiet zone). */
export function QrCode({ text, px, className = "qr" }: { text: string; px: number; className?: string }) {
  let shape: { n: number; d: string } | null = null;
  try {
    shape = qrPath(text);
  } catch {
    shape = null;
  }
  if (!shape)
    return (
      <span className={`${className} qr-missing`} role="img" aria-label={S.qrUnavailable} style={{ width: px, height: px }}>
        {S.qrUnavailable}
      </span>
    );
  return (
    <svg className={className} viewBox={`0 0 ${shape.n} ${shape.n}`} width={px} height={px} shapeRendering="crispEdges" role="img" aria-label={S.qrAria} data-qr="real">
      <rect width={shape.n} height={shape.n} fill="#fff" />
      <path d={shape.d} fill="#000" />
    </svg>
  );
}

export const qrSize = (size: string | undefined) => QR_SIZES[(size as keyof typeof QR_SIZES) || "md"] || QR_SIZES.md;

const HEAD_ROLES = new Set(["principal", "head_teacher", "headmaster"]);

/** Signature cells for roles: printed name, uploaded signature or a dotted line, and the stamp beside the head's. */
export function SignatureCells({ roles, ctx }: { roles: string[]; ctx: BlockContext }) {
  const t = ctx.theme;
  return (
    <>
      {roles.map((r) => {
        const head = HEAD_ROLES.has(r);
        const name = r === "class_teacher" ? ctx.data.class_teacher : head ? ctx.school.head_name : "";
        const img = t.signatures[r];
        return (
          <div className="sig" key={r}>
            <div className="sigt">{S.signatureOf(ROLE_LABELS[r] || r)}</div>
            <div className="sign">{name || ""}</div>
            {img ? (
              <img className="sig-img" data-asset={`signature:${r}`} src={img} alt={S.signatureAlt} />
            ) : (
              <div className="sigl" data-asset={`signature:${r}`}>
                {S.signatureLine}
              </div>
            )}
            {head && t.stamp ? <img className="stamp" data-asset="stamp" src={t.stamp} alt={S.stampAlt} /> : null}
          </div>
        );
      })}
    </>
  );
}
