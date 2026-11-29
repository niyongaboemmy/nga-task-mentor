import { useLayoutEffect, useMemo, useRef, type CSSProperties, type ReactNode, type Ref } from "react";
import { BLOCKS, FONTS } from "../../../vendor/report-card-engine";
import type { Block, FontKey } from "../../../vendor/report-card-engine";
import type { BlockContext } from "./types";
import { buildContext, type BuildContextInput } from "./context";
import { blockRenderer } from "./registry";
import { fitTables } from "./fitTables";
import CardStyles from "./CardStyles";
import { CARD_STRINGS as S } from "./strings";

export interface ReportCardViewProps extends BuildContextInput {
  /** Edit mode shows placeholders, hover outlines and hidden-line guides. */
  editing?: boolean;
  /** Highlight results not assessed yet and drafted comments. */
  problems?: boolean;
  /** Watermark text; undefined = the theme's, null or "" = none (use "PROVISIONAL" on unapproved real cards). */
  watermark?: string | null;
  /** Extra content inside each block's <section> (the Studio's toolbars). */
  renderBlockChrome?: (block: Block, index: number, ctx: BlockContext) => ReactNode;
  /** Called after layout with true when a results table still overflows at 6 px. */
  onOverflow?: (overflow: boolean) => void;
  className?: string;
  ref?: Ref<HTMLDivElement>;
  /** Shown when the class has no learners. */
  empty?: ReactNode;
}

/**
 * One learner's report card, rendered from a ResultSet by the block
 * registry. Always light paper; the brand kit sets the CSS variables.
 * Every block is a <section data-block>, every rule data-line, every table or
 * box data-lines, every editable text data-edit, every heading data-col and
 * every number data-x, so editors can work on the card by clicking it.
 */
export default function ReportCardView(props: ReportCardViewProps) {
  const { def, editing, problems, watermark, renderBlockChrome, onOverflow, className = "", ref, empty } = props;
  const ctx = useMemo(
    () => buildContext(props),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [props.def, props.result, props.studentId, props.school, props.brand, props.resolveAsset, props.theme, props.version, props.verification, props.extras, props.editing, props.selection],
  );
  const localRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (!localRef.current) return;
    const left = fitTables(localRef.current);
    onOverflow?.(left.length > 0);
  });

  if (!ctx) return <>{empty ?? null}</>;
  const t = ctx.theme;
  const page = def.layout.page;
  const vars: Record<string, string | number> = {
    "--navy": t.accent,
    "--ink": t.ink,
    "--rule": t.rule,
    "--title-size": `${t.title_size}px`,
    "--title-align": t.title_align,
    "--title-case": t.title_case,
    "--head-font": t.heading_font ? FONTS[t.heading_font as FontKey] : "inherit",
    "--tb-w": `${t.table_w}px`,
    "--tb-style": t.table_style,
    "--bx-w": `${t.box_w}px`,
    "--bx-style": t.box_style,
    "--bx-r": `${t.box_radius}px`,
    "--gap": `${t.block_gap}px`,
  };
  if (t.head_band) vars["--band"] = t.head_band;
  if (t.group_band) vars["--band-2"] = t.group_band;
  if (t.stripe) vars["--stripe"] = t.stripe;
  const style = {
    ...vars,
    fontFamily: FONTS[(t.body_font || "inter") as FontKey],
    fontSize: `${t.base_size}px`,
    padding: `${Math.round(t.margin * 0.9)}px ${t.margin}px`,
  } as CSSProperties;
  const wmText = watermark === undefined ? t.watermark : watermark || "";
  const cls = [
    "rc-card",
    page.orientation === "landscape" ? "landscape" : "portrait",
    page.font === "serif" ? "serif" : "sans",
    `style-${page.style || "classic"}`,
    `borders-${t.borders}`,
    t.striped ? "striped" : "",
    editing ? "editing" : "",
    problems ? "problems" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");
  const selected = ctx.selection.blockId;

  return (
    <div
      ref={(el) => {
        localRef.current = el;
        if (typeof ref === "function") ref(el);
        else if (ref) (ref as { current: HTMLDivElement | null }).current = el;
      }}
      className={cls}
      style={style}
      data-orientation={page.orientation}
    >
      <CardStyles />
      {wmText ? (
        <div className="wm" style={{ opacity: t.watermark_opacity / 100 }} aria-hidden="true">
          {wmText}
        </div>
      ) : null}
      {def.layout.blocks.map((b, i) => {
        if (b.hidden) return null;
        const Renderer = blockRenderer(b.type);
        return (
          <section key={b.id} className={`blk${selected === b.id ? " sel" : ""}`} data-block={b.id} data-block-type={b.type} aria-label={BLOCKS[b.type] || b.type}>
            {Renderer ? <Renderer block={b} ctx={ctx} /> : <div className="note">{S.unknownBlock(b.type)}</div>}
            {renderBlockChrome ? renderBlockChrome(b, i, ctx) : null}
          </section>
        );
      })}
    </div>
  );
}
