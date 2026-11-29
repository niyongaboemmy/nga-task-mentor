import type { BlockRendererProps } from "./types";
import { CARD_STRINGS as S } from "./strings";

export default function FooterBlock({ ctx }: BlockRendererProps) {
  const sc = ctx.school;
  return <div className="ftr">{S.footer(sc.website || "", sc.email || "", sc.phone || "")}</div>;
}
