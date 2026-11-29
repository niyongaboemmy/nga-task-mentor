/**
 * Brand kit styles, on the Studio tokens (light and dark come from
 * .rcs-root). Blue only, no shadows, no accent strips, buttons rounded-full.
 */
const BRAND_CSS = `
.rcb-fold { border:1px solid var(--line); border-radius:14px; background:var(--pane); }
.rcb-fold > button.rcb-sum { width:100%; display:flex; align-items:center; justify-content:space-between; gap:8px; padding:10px 12px; background:transparent; border:0; color:var(--fg); font:inherit; font-size:13px; font-weight:600; cursor:pointer; border-radius:999px; text-align:left; }
.rcb-fold > button.rcb-sum:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
.rcb-fold > button.rcb-sum .chev { transition:transform .15s; color:var(--muted); flex:none; }
.rcb-fold[data-open="true"] > button.rcb-sum .chev { transform:rotate(180deg); }
.rcb-fold .rcb-body { padding:0 12px 12px; display:grid; gap:10px; }
.rcb-fold.focus { border-color:var(--accent); }
@media (prefers-reduced-motion: reduce) { .rcb-fold > button.rcb-sum .chev { transition:none; } }

.rcb-crow { display:grid; grid-template-columns:minmax(0,1fr) auto auto 28px; gap:6px 8px; align-items:center; }
.rcb-crow label { font-size:13px; min-width:0; }
.rcb-crow label small { display:block; font-size:11px; color:var(--muted); }
.rcb-swatch { width:44px; height:30px; border-radius:999px; border:1px solid var(--line); background:var(--raised); padding:2px; cursor:pointer; }
.rcb-swatch:disabled { cursor:default; opacity:.6; }
.rcb-hex { width:84px; font-family:var(--f-mono); font-size:12px; }
.rcb-hex[aria-invalid="true"] { border-color:var(--bad) !important; }
.rcb-guard { grid-column:1 / -1; display:flex; align-items:center; gap:8px; font-size:12px; flex-wrap:wrap; }
.rcb-guard .ratio { font-variant-numeric:tabular-nums; font-weight:600; }
.rcb-guard.ok { color:var(--ok); }
.rcb-guard.warn { color:var(--warn); }
.rcb-guard.bad { color:var(--bad); }
.rcb-err { grid-column:1 / -1; color:var(--bad); font-size:12px; margin:0; }

.rcb-reset { width:28px; height:28px; border-radius:999px; border:1px solid transparent; background:transparent; color:var(--muted); cursor:pointer; display:grid; place-items:center; flex:none; }
.rcb-reset:hover { color:var(--accent-text); background:var(--accent-softer); }
.rcb-reset:focus-visible { outline:2px solid var(--accent); outline-offset:1px; }
.rcb-origin { font-size:10.5px; border-radius:999px; padding:1px 7px; background:var(--sunk); color:var(--muted); white-space:nowrap; font-weight:500; }
.rcb-origin.card { background:var(--accent-soft); color:var(--accent-text); }

.rcb-presets { display:grid; grid-template-columns:repeat(auto-fill, minmax(118px, 1fr)); gap:6px; }
.rcb-preset { border:1px solid var(--line); background:var(--raised); color:var(--fg); border-radius:999px; padding:6px 10px; cursor:pointer; display:flex; align-items:center; gap:7px; font:inherit; font-size:12.5px; min-width:0; }
.rcb-preset:hover { border-color:var(--line-2); }
.rcb-preset[aria-pressed="true"] { border-color:var(--accent); background:var(--accent-softer); }
.rcb-preset .dots { display:flex; flex:none; }
.rcb-preset .dots i { width:12px; height:12px; border-radius:50%; border:1px solid rgba(0,0,0,.12); margin-left:-3px; }
.rcb-preset .dots i:first-child { margin-left:0; }
.rcb-preset span.n { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }

.rcb-asset { display:grid; grid-template-columns:52px minmax(0,1fr) auto; gap:10px; align-items:center; }
.rcb-aimg { width:52px; height:52px; border-radius:12px; border:1px dashed var(--line-2); background:#fff; display:grid; place-items:center; overflow:hidden; position:relative; color:#64748B; }
.rcb-aimg img { max-width:100%; max-height:100%; object-fit:contain; }
.rcb-aimg .ring { position:absolute; inset:0; display:grid; place-items:center; background:rgba(255,255,255,.82); }
.rcb-asset b { font-size:13px; font-weight:600; display:block; }
.rcb-asset small { font-size:11.5px; color:var(--muted); display:block; }
.rcb-asset small.err { color:var(--bad); }
.rcb-asset .acts { display:flex; gap:4px; align-items:center; }

.rcb-lib { display:grid; grid-template-columns:repeat(auto-fill, minmax(104px, 1fr)); gap:8px; }
.rcb-lib figure { margin:0; border:1px solid var(--line); border-radius:12px; padding:6px; display:grid; gap:4px; background:var(--raised); min-width:0; }
.rcb-lib figure .th { height:56px; border-radius:8px; background:#fff; display:grid; place-items:center; overflow:hidden; }
.rcb-lib figure .th img { max-width:100%; max-height:100%; object-fit:contain; }
.rcb-lib figcaption { font-size:11px; color:var(--muted); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.rcb-lib .acts { display:flex; gap:4px; flex-wrap:wrap; }

.rcb-callout { border-radius:14px; padding:10px 12px; background:var(--accent-softer); border:1px solid var(--accent-soft); display:grid; gap:4px; font-size:12.5px; }
.rcb-callout b { font-size:13px; display:flex; align-items:center; gap:6px; }
.rcb-callout.bad { background:var(--bad-soft); border-color:transparent; }
.rcb-callout.bad b { color:var(--bad); }

.rcb-qr { display:grid; grid-template-columns:auto minmax(0,1fr); gap:10px; align-items:center; }
.rcb-qr .code { background:#fff; border-radius:10px; padding:6px; border:1px solid var(--line); line-height:0; }

.rcb-lnctl { display:grid; gap:8px; padding:8px 0; border-top:1px solid var(--line); }
.rcb-lnctl:first-of-type { border-top:0; padding-top:0; }
.rcb-lnctl > b { font-size:12.5px; font-weight:600; }
.rcb-lnctl.focus > b { color:var(--accent-text); }

.rcb-phone-wrap { display:grid; justify-items:center; gap:8px; }
.rcb-phone-box { overflow:hidden; flex:none; }
.rcb-phone-box .rcs-phone { transform-origin:top left; }
`;

export default function BrandStyles() {
  return (
    <style href="rc-studio-brand-styles" precedence="default">
      {BRAND_CSS}
    </style>
  );
}
