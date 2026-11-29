/**
 * User-guide styles (tour, help drawer, welcome loop, tips), on the Studio
 * tokens from studioCss.ts (--pane, --raised, --line, --accent…), so light
 * and dark follow the shell. Blue only, flat (no shadows), no accent strips,
 * buttons rounded-full.
 */
export const GUIDE_CSS = `
/* tour: above drawers (61), dialogs (72) and the explain bubble (80) */
.rcg-tour { position:fixed; inset:0; z-index:90; }
.rcg-dim { position:fixed; inset:0; pointer-events:none; }
.rcg-dim path { fill:rgba(15,23,42,.55); }
.rcs-dark .rcg-dim path, .dark .rcg-dim path { fill:rgba(0,0,0,.72); }
.rcg-block { position:fixed; background:transparent; }
.rcg-ring { position:fixed; border:2px solid var(--accent); border-radius:14px; pointer-events:none; }
.rcg-card { position:fixed; background:var(--pane); color:var(--fg); border:1px solid var(--line-2); border-radius:18px; padding:14px 16px 12px; display:grid; gap:8px; outline:none; }
.rcg-card:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
.rcg-card h2 { font-size:16px; }
.rcg-card p { margin:0; font-size:13px; color:var(--muted); line-height:1.5; }
.rcg-eyebrow { font-size:11px; text-transform:uppercase; letter-spacing:.08em; color:var(--accent-text); font-weight:600; }
.rcg-progress { height:3px; border-radius:999px; background:var(--sunk); overflow:hidden; }
.rcg-progress span { display:block; height:100%; background:var(--accent); border-radius:999px; transition:width .2s ease-out; }
.rcg-try { font-size:12.5px; background:var(--accent-softer); color:var(--fg); border-radius:12px; padding:8px 10px; display:flex; align-items:center; gap:6px; flex-wrap:wrap; }
.rcg-try.ok { background:var(--ok-soft); color:var(--ok); font-weight:500; }
.rcg-wait { color:var(--muted); animation:rcs-pulse 1.4s ease-in-out infinite; }
.rcg-actions { display:flex; align-items:center; gap:6px; flex-wrap:wrap; margin-top:2px; }
.rcg-spacer { flex:1; }
body.rcg-touring .rcs-bubble, body.rcg-touring .rcs-hovertag { z-index:95; }

/* help drawer */
.rcg-help-scrim { position:fixed; inset:0; background:var(--scrim); z-index:73; }
.rcg-help { position:fixed; z-index:74; top:calc(10px + env(safe-area-inset-top,0px)); bottom:calc(10px + env(safe-area-inset-bottom,0px)); right:max(10px, env(safe-area-inset-right,0px));
  width:min(440px, calc(100vw - 20px)); display:grid; grid-template-rows:auto minmax(0,1fr) auto; overflow:hidden; background:var(--pane); border:1px solid var(--line-2); border-radius:18px; }
.rcg-help-head { padding:14px 16px 10px; border-bottom:1px solid var(--line); display:grid; gap:10px; }
.rcg-help-head .row { display:flex; align-items:center; gap:8px; }
.rcg-help-head h2 { font-size:17px; flex:1; }
.rcg-search { position:relative; }
.rcg-search svg { position:absolute; left:12px; top:50%; transform:translateY(-50%); color:var(--muted); pointer-events:none; }
.rcg-search input { width:100%; border-radius:999px !important; padding-left:34px !important; }
.rcg-help-body { padding:12px 16px 20px; display:grid; gap:18px; align-content:start; }
.rcg-help-foot { padding:10px 16px; border-top:1px solid var(--line); display:flex; gap:8px; flex-wrap:wrap; }
.rcg-group { display:grid; gap:6px; }
.rcg-group > h3 { font-size:11.5px; text-transform:uppercase; letter-spacing:.08em; color:var(--muted); font-weight:600; font-family:var(--f-body); margin:0; }
.rcg-art { display:grid; gap:2px; text-align:left; border:1px solid var(--line); background:var(--raised); color:var(--fg); border-radius:14px; padding:10px 12px; cursor:pointer; font:inherit; width:100%; }
.rcg-art:hover { border-color:var(--accent); }
.rcg-art b { font-size:13.5px; font-weight:600; }
.rcg-art span { font-size:12.5px; color:var(--muted); }
.rcg-art mark { background:var(--accent-soft); color:inherit; border-radius:4px; padding:0 2px; }
.rcg-status { font-size:12px; color:var(--muted); margin:0; }

/* article */
.rcg-md { display:grid; gap:10px; font-size:13.5px; line-height:1.6; }
.rcg-md h3 { font-size:15px; margin-top:8px; font-family:var(--f-display); scroll-margin-top:12px; }
.rcg-md h4 { font-size:13.5px; margin-top:4px; scroll-margin-top:12px; }
.rcg-md h3:focus, .rcg-md h4:focus { outline:none; }
.rcg-md h3.hl, .rcg-md h4.hl { background:var(--accent-softer); border-radius:8px; }
.rcg-md p, .rcg-md ul, .rcg-md ol { margin:0; }
.rcg-md ul, .rcg-md ol { padding-left:20px; display:grid; gap:4px; }
.rcg-md ul { list-style:disc; }
.rcg-md ol { list-style:decimal; }
.rcg-md code { font-family:var(--f-mono); font-size:12px; background:var(--sunk); border-radius:6px; padding:1px 5px; }
.rcg-md pre { background:var(--sunk); border-radius:12px; padding:10px 12px; overflow:auto; margin:0; }
.rcg-md pre code { background:transparent; padding:0; }
.rcg-note { background:var(--accent-softer); border-radius:12px; padding:8px 12px; }
.rcg-table { overflow:auto; border:1px solid var(--line); border-radius:12px; }
.rcg-table table { width:100%; border-collapse:collapse; font-size:12.5px; }
.rcg-table th, .rcg-table td { text-align:left; padding:6px 10px; border-bottom:1px solid var(--line); vertical-align:top; }
.rcg-table th { background:var(--sunk); font-weight:600; }
.rcg-table tr:last-child td { border-bottom:0; }
.rcg-link { color:var(--accent-text); font-weight:500; background:none; border:0; padding:0; cursor:pointer; font:inherit; text-decoration:underline; text-underline-offset:2px; border-radius:999px; }
.rcg-art-title { font-size:19px; font-family:var(--f-display); }
.rcg-art-summary { color:var(--muted); font-size:13px; margin:2px 0 0; }

/* welcome */
.rcg-welcome { display:grid; gap:14px; }
.rcg-welcome .eyebrow { font-size:11.5px; text-transform:uppercase; letter-spacing:.08em; color:var(--accent-text); font-weight:600; }
.rcg-welcome p.lead { margin:0; color:var(--muted); font-size:13.5px; }
.rcg-choices { display:grid; gap:8px; }
.rcg-choice { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:2px 10px; align-items:center; text-align:left; border:1px solid var(--line); background:var(--raised); color:var(--fg); border-radius:999px; padding:10px 18px; cursor:pointer; font:inherit; }
.rcg-choice:hover { border-color:var(--accent); }
.rcg-choice.pri { background:var(--accent); border-color:var(--accent); color:var(--accent-fg); }
.rcg-choice.pri:hover { background:var(--accent-2); }
.rcg-choice b { font-size:14px; font-weight:600; }
.rcg-choice small { font-size:12px; opacity:.8; grid-column:1; }
.rcg-choice .tag { grid-row:1 / span 2; grid-column:2; font-size:11px; border-radius:999px; padding:2px 8px; background:rgba(255,255,255,.2); }
.rcg-skip { justify-self:center; }
.rcg-loop { border:1px solid var(--line); border-radius:16px; background:var(--sunk); padding:14px; display:grid; place-items:center; overflow:hidden; }
.rcg-paper { width:min(300px,100%); background:#fff; color:#1e293b; border-radius:6px; border:1px solid #e2e8f0; padding:12px 14px; display:grid; gap:8px; position:relative; color-scheme:light; }
.rcg-paper .hdr { display:flex; align-items:center; gap:8px; }
.rcg-paper .crest { width:22px; height:22px; border-radius:999px; background:#2563eb; flex:none; }
.rcg-paper .bar { height:6px; border-radius:999px; background:#e2e8f0; }
.rcg-paper .ttl { font-size:12px; font-weight:700; text-align:center; padding:3px 4px; border-radius:4px; border:1px dashed transparent; white-space:nowrap; overflow:hidden; }
.rcg-paper .ttl.on { border-color:#2563eb; background:#eff6ff; }
.rcg-paper .rows { display:grid; gap:4px; }
.rcg-paper .rows i { display:block; height:5px; border-radius:999px; background:#f1f5f9; }
.rcg-cursor { position:absolute; width:14px; height:14px; pointer-events:none; color:#1e293b; }
.rcg-loop-cap { font-size:12px; color:var(--muted); margin:8px 0 0; text-align:center; }

/* contextual tips panel */
.rcg-tips { display:grid; gap:8px; }
.rcg-tips ul { margin:0; padding-left:18px; display:grid; gap:4px; font-size:12.5px; color:var(--muted); list-style:disc; }
.rcg-manager { display:flex; align-items:center; gap:12px; flex-wrap:wrap; border:1px solid var(--line); background:var(--pane); border-radius:18px; padding:14px 16px; }
.rcg-manager > div { flex:1 1 260px; min-width:0; }
.rcg-manager b { display:block; font-size:14px; }
.rcg-manager span { font-size:12.5px; color:var(--muted); }

@media (prefers-reduced-motion: reduce) {
  .rcg-wait { animation:none; }
  .rcg-progress span { transition:none; }
}
`;
