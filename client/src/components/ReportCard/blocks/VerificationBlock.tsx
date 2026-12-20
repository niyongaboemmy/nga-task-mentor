import type { BlockRendererProps } from "./types";
import { QrCode, qrSize } from "./parts";
import { CARD_STRINGS as S } from "./strings";

/** The required QR verification block: a real QR code of the card's verification link. */
export default function VerificationBlock({ block: b, ctx }: BlockRendererProps) {
  const v = ctx.verify;
  const align = b.align === "center" || b.align === "right" ? b.align : "left";
  const heading = String(b.text || S.verifyHeading).slice(0, 60);
  return (
    <div className={`ver ver-${align}`}>
      <QrCode text={v.url} px={qrSize(b.size)} />
      <div className="ver-t">
        <b data-edit={`block:${b.id}:text`}>{heading}</b>
        {/* A card issued before it had a Studio code prints no code: the QR carries the old link. */}
        <span>
          {v.code ? (
            <>
              {S.verifyScan} <b>{v.code}</b> · {S.verifyVersion(v.version)}
            </>
          ) : (v as { pending?: boolean }).pending ? (
            S.verifyPreview
          ) : (
            S.verifyVersion(v.version)
          )}
        </span>
        {b.show_link === false ? null : <span className="ver-url">{v.url.replace(/^https?:\/\//, "")}</span>}
      </div>
    </div>
  );
}
