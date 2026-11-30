/**
 * Styles of the guided steps, the properties panels, the reference photo and
 * the full screen preview. They build on the shell tokens (--accent, --line,
 * --raised ...), so light and dark follow the shell. Blue only, flat, every
 * button rounded-full.
 */
export const PHASE6_CSS = `
.rcs-root .rcs6-chips { display:flex; flex-wrap:wrap; gap:6px; }
.rcs-root .rcs6-chip { display:inline-flex; align-items:center; gap:4px; border:1px solid var(--line); background:var(--raised); color:var(--fg); border-radius:999px; padding:3px 10px; font:inherit; font-size:12.5px; line-height:1.4; }
.rcs-root button.rcs6-chip { cursor:pointer; }
.rcs-root button.rcs6-chip:hover { border-color:var(--line-2); }
.rcs-root .rcs6-chip[aria-pressed="true"] { background:var(--accent-soft); border-color:var(--accent); }
.rcs-root .rcs6-chip .x { border:0; background:transparent; color:var(--muted); cursor:pointer; border-radius:999px; width:18px; height:18px; display:inline-grid; place-items:center; padding:0; font:inherit; }
.rcs-root .rcs6-chip .x:hover { background:var(--sunk); color:var(--fg); }
.rcs-root .rcs6-chip.busy { opacity:.7; }
.rcs-root .rcs6-chip .mark { color:var(--warn); font-weight:600; }
.rcs-root .rcs6-callout { border:1px solid var(--accent-soft); background:var(--accent-softer); border-radius:14px; padding:10px 12px; display:grid; gap:4px; font-size:12.5px; }
.rcs-root .rcs6-callout b { font-size:13px; }
.rcs-root .rcs6-callout .ok { color:var(--ok); }
.rcs-root .rcs6-drop { border:1.5px dashed var(--line-2); border-radius:14px; padding:14px; display:grid; gap:4px; text-align:center; cursor:pointer; background:var(--raised); transition:border-color .12s, background-color .12s; }
.rcs-root .rcs6-drop:hover, .rcs-root .rcs6-drop.over { border-color:var(--accent); background:var(--accent-softer); }
.rcs-root .rcs6-drop b { font-size:13px; }
.rcs-root .rcs6-drop span { font-size:12px; color:var(--muted); }
.rcs-root .rcs6-drop:focus-within { outline:2px solid var(--accent); outline-offset:2px; }
.rcs-root .rcs6-reftile { display:flex; gap:10px; align-items:center; }
.rcs-root .rcs6-reftile img { width:56px; height:72px; object-fit:cover; border-radius:8px; border:1px solid var(--line); background:#fff; }
.rcs-root .rcs6-addgrid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:6px; }
.rcs-root .rcs6-addgrid button { border:1px dashed var(--line-2); background:transparent; color:var(--fg); border-radius:999px; padding:6px 10px; font:inherit; font-size:12.5px; cursor:pointer; text-align:left; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.rcs-root .rcs6-addgrid button:hover, .rcs-root .rcs6-addgrid button:focus-visible { border-color:var(--accent); background:var(--accent-softer); }
.rcs-root .rcs6-thumb { height:96px; border-radius:10px; border:1px solid var(--line); background:#fff; position:relative; overflow:hidden; color-scheme:light; }
.rcs-root .rcs6-thumb > div { transform-origin:top left; position:absolute; top:0; left:0; pointer-events:none; }
.rcs-root .rcs6-example { display:block; margin-top:4px; font-family:var(--f-mono); font-size:11px !important; color:var(--accent-text) !important; overflow-wrap:anywhere; }
.rcs-root .rcs6-err { color:var(--bad); font-size:12px; margin:2px 0 0; }
.rcs-root .rcs6-warn { color:var(--warn); font-size:12px; margin:2px 0 0; }
.rcs-root .rcs6-num { width:84px; text-align:right; }
.rcs-root input[aria-invalid="true"], .rcs-root select[aria-invalid="true"] { border-color:var(--bad) !important; }
.rcs-root .rcs6-part { border:1px solid var(--line); border-radius:12px; padding:8px; display:grid; gap:6px; background:var(--raised); }
.rcs-root .rcs6-part .hd { display:flex; align-items:center; gap:6px; }
.rcs-root .rcs6-part .code { font-family:var(--f-mono); font-size:12px; color:var(--muted); min-width:34px; }
.rcs-root .rcs6-part input[type="text"] { flex:1; min-width:0; }
.rcs-root .rcs6-blist { list-style:none; margin:0; padding:0; display:grid; gap:4px; }
.rcs-root .rcs6-blist li { display:flex; align-items:center; gap:6px; border:1px solid var(--line); border-radius:12px; padding:4px 6px; background:var(--raised); }
.rcs-root .rcs6-blist li.on { border-color:var(--accent); background:var(--accent-softer); }
.rcs-root .rcs6-blist li.off .bn { color:var(--muted); text-decoration:line-through; } /* faint (2.6:1) was too light for a button label */
.rcs-root .rcs6-blist li.over { border-color:var(--accent); border-style:dashed; }
.rcs-root .rcs6-blist li.dragging { opacity:.4; }
.rcs-root .rcs6-blist .grip { border:0; background:transparent; color:var(--muted); cursor:grab; width:24px; height:26px; border-radius:999px; display:grid; place-items:center; touch-action:none; padding:0; }
.rcs-root .rcs6-blist .grip:hover { background:var(--sunk); color:var(--fg); }
.rcs-root .rcs6-blist .bn { flex:1; min-width:0; border:0; background:transparent; color:var(--fg); text-align:left; cursor:pointer; padding:3px 2px; font:inherit; font-weight:500; font-size:13px; border-radius:999px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.rcs-root .rcs6-blist .eye { border:0; background:transparent; color:var(--muted); width:28px; height:28px; border-radius:999px; display:grid; place-items:center; cursor:pointer; padding:0; }
.rcs-root .rcs6-blist .eye:hover { background:var(--sunk); color:var(--fg); }
.rcs-root .rcs6-dragghost { display:flex; align-items:center; gap:8px; border:1px solid var(--accent); background:var(--pane); color:var(--fg); border-radius:12px; padding:6px 10px; font-size:13px; font-weight:500; cursor:grabbing; }
.rcs-root .rcs6-stats { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:6px; }
.rcs-root .rcs6-stat { border:1px solid var(--line); border-radius:12px; padding:8px 10px; background:var(--raised); display:grid; gap:2px; }
.rcs-root .rcs6-stat b { font-family:var(--f-display); font-size:18px; line-height:1.1; font-variant-numeric:tabular-nums; }
.rcs-root .rcs6-stat span { font-size:11.5px; color:var(--muted); }
.rcs-root .rcs6-stat.warn b { color:var(--warn); }
.rcs-root .rcs6-rows { display:grid; gap:2px; font-size:12.5px; }
.rcs-root .rcs6-rows .r { display:grid; grid-template-columns:minmax(0,1fr) 54px 54px 54px; gap:6px; align-items:center; padding:4px 6px; border-radius:8px; }
.rcs-root .rcs6-rows .r:nth-child(even) { background:var(--sunk); }
.rcs-root .rcs6-rows .r.h { color:var(--muted); font-size:11px; background:transparent; }
.rcs-root .rcs6-rows .r span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.rcs-root .rcs6-rows .n { text-align:right; font-variant-numeric:tabular-nums; }
.rcs-root .rcs6-rows .up { color:var(--ok); }
.rcs-root .rcs6-rows .down { color:var(--bad); }
.rcs-root .rcs6-spin { display:inline-block; width:12px; height:12px; border-radius:999px; border:2px solid var(--line-2); border-top-color:var(--accent); animation:rcs6spin .8s linear infinite; vertical-align:-2px; }
@keyframes rcs6spin { to { transform:rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .rcs-root .rcs6-spin { animation-duration:2.4s; } }
.rcs-root .rcs6-item-spin { width:22px; height:22px; display:grid; place-items:center; }
.rcs-root .rcs6-settings { display:grid; gap:10px; }
.rcs-root .rcs6-code { font-family:var(--f-mono); font-size:11.5px; background:var(--sunk); border-radius:10px; padding:8px 10px; overflow-wrap:anywhere; }
.rcs-root .rcs6-ro { display:grid; grid-template-columns:auto minmax(0,1fr); gap:2px 10px; font-size:12.5px; }
.rcs-root .rcs6-ro dt { color:var(--muted); }
.rcs-root .rcs6-ro dd { margin:0; overflow-wrap:anywhere; }

/* Reference photo beside the card: the canvas makes room for it, the photo sits in that room. */
.rcs-cscroll:has(.rcs6-refspace) { padding-left:min(42%, 520px); }
.rcs6-refspace { display:none; }
.rcs6-ref { position:fixed; z-index:20; display:grid; grid-template-rows:auto minmax(0,1fr); gap:6px; border:1px solid var(--line); border-radius:14px; background:var(--pane); padding:8px; }
.rcs6-ref header { display:flex; align-items:center; gap:6px; font-size:12px; color:var(--muted); }
.rcs6-ref header span { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.rcs6-ref .img { overflow:auto; overscroll-behavior:contain; border-radius:10px; background:#fff; color-scheme:light; }
.rcs6-ref img { display:block; width:100%; height:auto; }
.rcs6-ref input[type="range"] { width:90px; }
.rcs6-ref .img object, .rcs6-ref .img embed { display:block; width:100%; height:100%; min-height:360px; border:0; }
.rcs6-ref .img .fallback { padding:16px; display:grid; gap:8px; justify-items:start; font-size:13px; color:#334155; }
.rcs6-ref .img .fallback a { color:#2563EB; }
.rcs6-ref.narrow { z-index:30; }
.rcs6-ref .swap { border:1px solid var(--line); background:var(--raised); color:var(--fg); border-radius:999px; padding:4px 12px; font:inherit; font-size:12px; cursor:pointer; flex:none; }
.rcs6-ref .swap:hover { border-color:var(--accent); }

/* Full screen class pack */
.rcs-root .rcs6-fs-ph { background:#fff; color-scheme:light; display:grid; place-items:center; }
.rcs-root .rcs6-fs-count { font-variant-numeric:tabular-nums; }
`;
