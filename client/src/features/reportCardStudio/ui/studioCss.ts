/**
 * Studio shell styles (plan 8.1 / 8.2), ported from the prototype. Tokens
 * follow tailwind.config.js (primary #2563eb, surface #f8fafc, border
 * #e2e8f0; dark = black frame, panel.dark / panel.raised / panel.line).
 * Blue only, flat (no shadows), no accent strips, every button rounded-full.
 * Layout and container queries live here because Tailwind 3 has no
 * container queries; components use Tailwind for the rest.
 */
export const STUDIO_CSS = `
.rcs-root { --bg:#F8FAFC; --pane:#FFFFFF; --raised:#FFFFFF; --sunk:#F1F5F9; --line:#E2E8F0; --line-2:#CBD5E1; --fg:#1E293B; --muted:#64748B; --faint:#94A3B8;
  --accent:#2563EB; --accent-2:#1D4ED8; --accent-text:#2563EB; --accent-fg:#FFFFFF; --accent-soft:#DBEAFE; --accent-softer:#EFF6FF;
  --ok:#047857; --ok-soft:#ECFDF5; --warn:#B45309; --warn-soft:#FFFBEB; --bad:#B91C1C; --bad-soft:#FEF2F2;
  --dot:#DDE3EC; --bezel:#111827; --scrim:rgba(15,23,42,.45);
  --f-display:"Space Grotesk","Segoe UI",system-ui,sans-serif; --f-body:Inter,"Segoe UI",system-ui,sans-serif; --f-mono:"JetBrains Mono",ui-monospace,Menlo,monospace;
  color-scheme:light; }
.dark .rcs-root, .rcs-root.rcs-dark { --bg:#000000; --pane:#0B0D12; --raised:#12151C; --sunk:#050608; --line:rgba(255,255,255,.07); --line-2:rgba(255,255,255,.13); --fg:#F1F5F9; --muted:#94A3B8; --faint:#64748B;
  /* white on #3B82F6 is 3.7:1 (primary buttons, current step); #2563EB keeps white text at 5.2:1 */
  --accent:#2563EB; --accent-2:#1D4ED8; --accent-text:#60A5FA; --accent-fg:#FFFFFF; --accent-soft:rgba(59,130,246,.18); --accent-softer:rgba(59,130,246,.09);
  --ok:#34D399; --ok-soft:rgba(16,185,129,.13); --warn:#FBBF24; --warn-soft:rgba(245,158,11,.13); --bad:#F87171; --bad-soft:rgba(239,68,68,.13);
  --dot:rgba(255,255,255,.055); --bezel:#262A33; --scrim:rgba(0,0,0,.65); color-scheme:dark; }
.rcs-root { background:var(--bg); color:var(--fg); font-family:var(--f-body); font-size:14px; line-height:1.45; }
.rcs-root *, .rcs-root *::before, .rcs-root *::after { box-sizing:border-box; }
.rcs-root h1, .rcs-root h2, .rcs-root h3 { font-family:var(--f-display); margin:0; }
.rcs-root :focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
.rcs-root [hidden] { display:none !important; }
.rcs-root .mono { font-family:var(--f-mono); }
.rcs-root.rcs-portal { background:transparent; }

/* one fixed screen: top bar, then guide · canvas · properties; only pane bodies scroll */
.rcs-app { position:fixed; inset:0; display:grid; gap:10px; overflow:hidden;
  grid-template-rows:auto minmax(0,1fr);
  grid-template-columns:clamp(280px,21vw,360px) minmax(0,1fr) clamp(272px,19vw,340px);
  grid-template-areas:"top top top" "rail canvas insp";
  padding:10px max(16px, env(safe-area-inset-right,0px)) 10px max(16px, env(safe-area-inset-left,0px)); }
.rcs-pane { background:var(--pane); border:1px solid var(--line); border-radius:18px; min-height:0; min-width:0; }
.rcs-top { grid-area:top; display:flex; align-items:center; gap:10px 16px; flex-wrap:wrap; padding:2px; min-height:42px; }
.rcs-back { flex:none; }
@media (max-width:860px) { .rcs-back-lbl { display:none; } }
.rcs-rail { grid-area:rail; display:grid; grid-template-rows:auto minmax(0,1fr) auto; overflow:hidden; }
.rcs-canvas { grid-area:canvas; display:grid; grid-template-rows:auto minmax(0,1fr) auto; overflow:hidden; container-type:inline-size; position:relative; }
.rcs-insp { grid-area:insp; display:grid; grid-template-rows:auto minmax(0,1fr); overflow:hidden; }
.rcs-scroll { overflow:auto; overscroll-behavior:contain; min-height:0; }

/* top bar */
.rcs-brand { display:flex; align-items:center; gap:10px; }
.rcs-logo { width:34px; height:34px; border-radius:10px; background:var(--accent); display:grid; place-items:center; color:var(--accent-fg); flex:none; }
.rcs-brand b { font-family:var(--f-display); font-size:16px; display:block; line-height:1.1; }
.rcs-brand span { font-size:12px; color:var(--muted); }
.rcs-seg { display:inline-flex; background:var(--raised); border:1px solid var(--line); border-radius:999px; padding:3px; gap:2px; flex:none; }
.rcs-seg button { border:0; background:transparent; padding:5px 12px; border-radius:999px; cursor:pointer; color:var(--muted); font-weight:500; white-space:nowrap; font:inherit; }
.rcs-seg button:hover { color:var(--fg); }
.rcs-seg button[aria-pressed="true"] { background:var(--accent); color:var(--accent-fg); }
.rcs-seg.sm button { padding:3px 10px; font-size:12.5px; }
.rcs-name { display:flex; align-items:center; gap:8px; min-width:0; }
.rcs-name input { border:1px solid transparent; background:transparent; color:var(--fg); font-family:var(--f-display); font-weight:600; font-size:15px; padding:4px 8px; border-radius:10px; width:230px; min-width:0; }
.rcs-name input:hover, .rcs-name input:focus { border-color:var(--line); background:var(--pane); }
.rcs-name input[aria-invalid="true"] { border-color:var(--bad); }
.rcs-pill { font-size:12px; border-radius:999px; padding:3px 10px; background:var(--accent-soft); color:var(--accent-text); white-space:nowrap; font-weight:500; display:inline-flex; align-items:center; gap:4px; }
.rcs-pill.ok { background:var(--ok-soft); color:var(--ok); }
.rcs-pill.warn { background:var(--warn-soft); color:var(--warn); }
.rcs-pill.bad { background:var(--bad-soft); color:var(--bad); }
.rcs-pill.mute { background:var(--sunk); color:var(--muted); }
.rcs-steps { display:flex; gap:4px; list-style:none; margin:0 auto; padding:0; }
.rcs-steps button { display:flex; align-items:center; gap:8px; border:1px solid var(--line); background:var(--raised); border-radius:999px; padding:4px 12px 4px 4px; cursor:pointer; color:var(--muted); font-weight:500; white-space:nowrap; font:inherit; }
.rcs-steps .n { width:24px; height:24px; border-radius:999px; display:grid; place-items:center; background:var(--sunk); font-size:12px; font-weight:600; }
.rcs-steps button[aria-current="step"] { border-color:var(--accent); color:var(--fg); background:var(--accent-softer); }
.rcs-steps button[aria-current="step"] .n { background:var(--accent); color:var(--accent-fg); }
.rcs-steps button.done .n { background:var(--ok-soft); color:var(--ok); }
.rcs-actions { display:flex; align-items:center; gap:6px; flex-wrap:wrap; }
.rcs-saved { font-size:12px; color:var(--muted); white-space:nowrap; display:inline-flex; align-items:center; gap:6px; }
.rcs-saved.warn { color:var(--warn); }
.rcs-saved.bad { color:var(--bad); }
.rcs-dot { width:7px; height:7px; border-radius:999px; background:var(--accent); display:inline-block; }
.rcs-dot.spin { animation:rcs-pulse 1s ease-in-out infinite; }
@keyframes rcs-pulse { 50% { opacity:.25; } }
.rcs-btn { border:1px solid var(--line); background:var(--raised); color:var(--fg); border-radius:999px; padding:6px 14px; cursor:pointer; font:inherit; font-weight:500; display:inline-flex; align-items:center; gap:6px; white-space:nowrap; }
.rcs-btn:hover { border-color:var(--accent); }
.rcs-btn.pri { background:var(--accent); border-color:var(--accent); color:var(--accent-fg); }
.rcs-btn.pri:hover { background:var(--accent-2); }
.rcs-btn.ghost { border-color:transparent; background:transparent; color:var(--muted); }
.rcs-btn.ghost:hover { color:var(--fg); background:var(--sunk); }
.rcs-btn.sm { padding:3px 10px; font-size:12.5px; }
/* display:flex beats Tailwind's .block utility (display:block), which would drop the icon onto its own line. */
.rcs-btn.block { display:flex; width:100%; justify-content:center; white-space:normal; text-align:center; }
.rcs-btn:disabled { opacity:.45; cursor:default; }
.rcs-ico { border:1px solid var(--line); background:var(--raised); color:var(--fg); border-radius:999px; width:32px; height:32px; display:inline-grid; place-items:center; cursor:pointer; padding:0; flex:none; position:relative; }
.rcs-ico:hover { border-color:var(--accent); }
.rcs-ico:disabled { opacity:.4; cursor:default; }
.rcs-kbd { font-family:var(--f-mono); font-size:11px; border:1px solid var(--line-2); border-bottom-width:2px; border-radius:6px; padding:0 5px; color:var(--muted); background:var(--sunk); white-space:nowrap; }
.rcs-badge { position:absolute; top:-4px; right:-4px; min-width:17px; height:17px; border-radius:999px; background:var(--accent); color:var(--accent-fg); font-size:10.5px; font-weight:700; display:grid; place-items:center; padding:0 4px; border:2px solid var(--bg); }
.rcs-badge.bad { background:var(--bad); color:#fff; }

/* pane chrome */
.rcs-ph { padding:14px 16px 10px; border-bottom:1px solid var(--line); display:grid; gap:2px; }
.rcs-ph .eyebrow { font-size:11.5px; text-transform:uppercase; letter-spacing:.08em; color:var(--accent-text); font-weight:600; display:flex; align-items:center; gap:4px; }
.rcs-ph h2 { font-size:17px; }
.rcs-ph p { margin:0; color:var(--muted); font-size:13px; }
.rcs-pb { padding:12px 16px 18px; display:grid; grid-template-columns:minmax(0,1fr); gap:16px; align-content:start; }
.rcs-pf { padding:10px 16px; border-top:1px solid var(--line); display:flex; gap:8px; justify-content:space-between; align-items:center; }
.rcs-grp { display:grid; grid-template-columns:minmax(0,1fr); gap:8px; }
.rcs-grp > h3 { font-size:13px; font-weight:600; font-family:var(--f-body); display:flex; justify-content:space-between; align-items:center; gap:8px; }
.rcs-hint { font-size:12.5px; color:var(--muted); margin:0; }
.rcs-row { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
.rcs-row > .grow { flex:1 1 120px; min-width:0; }
.rcs-root select, .rcs-root input[type="text"], .rcs-root input[type="number"], .rcs-root textarea { background:var(--raised); color:var(--fg); border:1px solid var(--line); border-radius:10px; padding:6px 10px; min-width:0; font:inherit; }
.rcs-root input[type="range"] { accent-color:var(--accent); width:100%; }
.rcs-list { display:grid; gap:6px; }
.rcs-item { display:grid; grid-template-columns:22px minmax(0,1fr) auto; gap:10px; align-items:start; border:1px solid var(--line); border-radius:12px; padding:9px 10px; }
.rcs-item .st { width:22px; height:22px; border-radius:999px; display:grid; place-items:center; font-size:12px; font-weight:700; }
.rcs-item .st.ok { background:var(--ok-soft); color:var(--ok); }
.rcs-item .st.warn { background:var(--warn-soft); color:var(--warn); }
.rcs-item .st.bad { background:var(--bad-soft); color:var(--bad); }
.rcs-item .st.info { background:var(--accent-soft); color:var(--accent-text); }
.rcs-item b { font-size:13px; font-weight:600; display:block; }
.rcs-item small { color:var(--muted); font-size:12px; display:block; }
.rcs-kv { display:grid; grid-template-columns:auto minmax(0,1fr); gap:4px 12px; font-size:13px; margin:0; }
.rcs-kv dt { color:var(--muted); }
.rcs-kv dd { margin:0; font-variant-numeric:tabular-nums; }
.rcs-explain { font-family:var(--f-mono); font-size:12px; background:var(--sunk); border-radius:12px; padding:10px 12px; overflow-wrap:anywhere; line-height:1.6; }
.rcs-tiles { display:grid; gap:8px; grid-template-columns:repeat(3,minmax(0,1fr)); }
/* Selection tiles are cards, not pills: a pill shape clips multi-line text into a circle. Action buttons stay rounded-full. */
.rcs-tile { border:1px solid var(--line); background:var(--raised); color:var(--fg); border-radius:14px; padding:10px 12px; text-align:left; justify-items:stretch; cursor:pointer; display:grid; gap:4px; align-content:start; min-width:0; font:inherit; transition:border-color .15s, background .15s; }
.rcs-tile:has(.rcs6-thumb) { border-radius:18px; padding:8px; }
.rcs-tile:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
.rcs-tile:hover { border-color:var(--line-2); }
/* New card: the three starting cards (live preview on a soft sheet, title, hint, tags, ✓ when selected). */
.rcs-starts { display:grid; gap:12px; grid-template-columns:repeat(3,minmax(0,1fr)); }
@media (max-width:640px) { .rcs-starts { grid-template-columns:minmax(0,1fr); } }
.rcs-start { position:relative; display:flex; flex-direction:column; min-width:0; padding:0; text-align:left; font:inherit; color:var(--fg); background:var(--raised); border:1px solid var(--line); border-radius:18px; overflow:hidden; cursor:pointer; transition:border-color .15s, background .15s, transform .15s; }
.rcs-start:hover { border-color:var(--line-2); transform:translateY(-2px); }
.rcs-start:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
.rcs-start[aria-pressed="true"] { border-color:var(--accent); background:var(--accent-softer); }
.rcs-start:disabled { opacity:.6; cursor:default; transform:none; }
.rcs-start-preview { position:relative; display:block; height:150px; padding:14px 16px 0; background:var(--sunk); border-bottom:1px solid var(--line); overflow:hidden; }
.rcs-start-preview .rcs-thumb { height:100%; border:1px solid var(--line); border-bottom:0; border-radius:10px 10px 0 0; }
.rcs-start-check { position:absolute; top:10px; right:10px; width:24px; height:24px; border-radius:999px; background:var(--accent); color:#fff; display:grid; place-items:center; }
.rcs-start-body { display:grid; gap:6px; padding:12px 14px 14px; }
.rcs-start-title { font-size:14px; font-weight:600; line-height:1.3; }
.rcs-start-hint { font-size:12px; line-height:1.45; color:var(--muted); display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; }
.rcs-start-tags { display:flex; flex-wrap:wrap; gap:4px; }
.rcs-start-tags > span { font-size:11px; line-height:1; padding:4px 8px; border-radius:999px; border:1px solid var(--line); background:var(--sunk); color:var(--muted); }
.rcs-start[aria-pressed="true"] .rcs-start-tags > span { border-color:transparent; background:var(--accent-soft); color:var(--accent-text); }
@media (prefers-reduced-motion: reduce) { .rcs-start, .rcs-tile { transition:none; } .rcs-start:hover { transform:none; } }
/* starting card dialog: sections of cards, a scrolling body and a sticky footer */
.rcs-dialog.rcs-newcard { width:min(1120px, calc(100vw - 32px)); max-height:min(900px, 100%); padding:0; gap:0; overflow:hidden; display:grid; grid-template-rows:auto minmax(0,1fr) auto; }
.rcs-newcard-head { padding:20px 24px 12px; display:grid; gap:4px; border-bottom:1px solid var(--line); }
.rcs-newcard-body { overflow:auto; overscroll-behavior:contain; padding:16px 24px 24px; display:grid; gap:24px; align-content:start; }
.rcs-newcard-foot { position:sticky; bottom:0; padding:12px 24px calc(14px + env(safe-area-inset-bottom,0px)); border-top:1px solid var(--line); background:var(--pane); display:grid; grid-template-columns:minmax(0,1fr) auto; gap:8px 16px; align-items:end; }
.rcs-newcard-foot .rcs-row { flex-wrap:nowrap; }
.rcs-ssec { display:grid; gap:10px; }
.rcs-ssec-head { display:flex; flex-wrap:wrap; align-items:center; gap:6px 10px; }
.rcs-ssec-head h3 { font-size:15px; font-weight:600; display:inline-flex; align-items:center; gap:6px; }
.rcs-ssec-head .rcs-pill { font-size:11px; padding:2px 8px; }
.rcs-ssec-head .grow { flex:1 1 auto; }
.rcs-ssec > p { margin:-4px 0 0; }
.rcs-starts.auto { grid-template-columns:repeat(auto-fill, minmax(210px, 1fr)); }
.rcs-start-wrap { position:relative; min-width:0; display:flex; }
.rcs-start-wrap > .rcs-start { flex:1; }
.rcs-start-meta { display:flex; flex-wrap:wrap; align-items:center; gap:4px 8px; font-size:11.5px; color:var(--muted); }
.rcs-start-meta .rcs-pill { font-size:11px; padding:2px 8px; }
.rcs-start-more { position:absolute; top:10px; left:10px; z-index:1; width:28px; height:28px; border-radius:999px; border:1px solid var(--line); background:var(--pane); color:var(--fg); display:grid; place-items:center; cursor:pointer; }
.rcs-start-more:hover, .rcs-start-more:focus-visible { border-color:var(--accent); color:var(--accent-text); }
.rcs-start-menu { position:absolute; top:42px; left:10px; z-index:2; width:min(240px, calc(100% - 20px)); background:var(--pane); border:1px solid var(--line-2); border-radius:14px; padding:6px; display:grid; gap:2px; }
.rcs-start-menu button { border:0; background:transparent; color:var(--fg); border-radius:999px; padding:8px 12px; text-align:left; cursor:pointer; display:flex; align-items:center; gap:8px; font:inherit; font-size:13px; }
.rcs-start-menu button:hover, .rcs-start-menu button:focus-visible { background:var(--raised); }
.rcs-start-menu button.bad { color:var(--bad); }
.rcs-start-menu button:disabled { opacity:.5; cursor:default; }
.rcs-start-menu p { margin:2px 8px 4px; font-size:12px; color:var(--muted); }
.rcs-start.blank .rcs-start-preview { background:var(--accent-softer); }
.rcs-search { position:relative; display:flex; align-items:center; min-width:min(260px, 100%); }
.rcs-search svg { position:absolute; left:12px; color:var(--muted); pointer-events:none; }
.rcs-search input { width:100%; border:1px solid var(--line); background:var(--raised); color:var(--fg); border-radius:999px; padding:7px 34px 7px 34px; font:inherit; font-size:13px; }
.rcs-search input:focus-visible { outline:2px solid var(--accent); outline-offset:1px; }
.rcs-search button { position:absolute; right:6px; width:24px; height:24px; border-radius:999px; border:0; background:transparent; color:var(--muted); display:grid; place-items:center; cursor:pointer; }
.rcs-search button:hover { background:var(--sunk); color:var(--fg); }
.rcs-start-skel { border:1px solid var(--line); border-radius:18px; overflow:hidden; background:var(--raised); }
.rcs-start-skel > div:first-child { height:150px; background:var(--sunk); border-bottom:1px solid var(--line); }
.rcs-start-skel > div:last-child { padding:12px 14px 14px; display:grid; gap:8px; }
.rcs-start-skel i { display:block; height:10px; border-radius:999px; background:var(--sunk); animation:rcs-skel-pulse 1.2s ease-in-out infinite; }
@keyframes rcs-skel-pulse { 0%, 100% { opacity:1; } 50% { opacity:.5; } }

/* reference example: drop zone and preview tile (dialog + Start step) */
.rcs-drop { border:1.5px dashed var(--line-2); border-radius:16px; padding:14px 16px; display:flex; align-items:center; gap:12px; cursor:pointer; background:var(--raised); transition:border-color .12s, background-color .12s; }
.rcs-drop:hover, .rcs-drop.over { border-color:var(--accent); background:var(--accent-softer); }
.rcs-drop:focus-within { outline:2px solid var(--accent); outline-offset:2px; }
.rcs-drop.disabled { opacity:.6; cursor:default; }
.rcs-drop .ico { flex:none; width:36px; height:36px; border-radius:999px; background:var(--accent-soft); color:var(--accent-text); display:grid; place-items:center; }
.rcs-drop .txt { display:grid; gap:2px; min-width:0; }
.rcs-drop .txt b { font-size:13px; font-weight:600; }
.rcs-drop .txt span { font-size:12px; color:var(--muted); }
.rcs-drop.stack { flex-direction:column; text-align:center; }
.rcs-reffile { display:flex; align-items:center; gap:12px; border:1px solid var(--line); border-radius:16px; padding:10px 12px; background:var(--raised); min-width:0; }
.rcs-reffile .pv { flex:none; width:52px; height:68px; border-radius:8px; border:1px solid var(--line); background:#fff; overflow:hidden; display:grid; place-items:center; color:var(--accent-text); color-scheme:light; }
.rcs-reffile .pv img { width:100%; height:100%; object-fit:cover; }
.rcs-reffile .pv span { font-size:11px; font-weight:600; }
.rcs-reffile .meta { display:grid; gap:2px; min-width:0; flex:1; }
.rcs-reffile .meta b { font-size:13px; font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.rcs-reffile .meta span { font-size:12px; color:var(--muted); }
.rcs-newcard-example { display:grid; gap:8px; }

/* AI suggestions list */
.rcs-sugg { list-style:none; margin:0; padding:0; display:grid; gap:6px; max-height:min(50vh, 420px); overflow:auto; }
.rcs-sugg li label { display:flex; gap:10px; align-items:flex-start; border:1px solid var(--line); border-radius:14px; padding:10px 12px; cursor:pointer; background:var(--raised); }
.rcs-sugg li label:hover { border-color:var(--line-2); }
.rcs-sugg li input { margin-top:2px; accent-color:var(--accent); }
.rcs-sugg li input:checked + span b { color:var(--accent-text); }
.rcs-sugg li span { display:grid; gap:2px; font-size:13px; }
.rcs-sugg li small { font-size:12px; color:var(--muted); }

/* tag editor (publish to library) */
.rcs-tags { display:flex; flex-wrap:wrap; gap:6px; align-items:center; border:1px solid var(--line); border-radius:14px; padding:6px 8px; background:var(--raised); }
.rcs-tags input { flex:1 1 120px; min-width:80px; border:0 !important; background:transparent !important; padding:4px !important; font:inherit; font-size:13px; color:var(--fg); }
.rcs-tags input:focus { outline:none; }
.rcs-tags:focus-within { outline:2px solid var(--accent); outline-offset:1px; }
.rcs-tag { display:inline-flex; align-items:center; gap:4px; font-size:12px; border-radius:999px; padding:2px 4px 2px 10px; background:var(--accent-soft); color:var(--accent-text); }
.rcs-tag button { border:0; background:transparent; color:inherit; width:18px; height:18px; border-radius:999px; display:grid; place-items:center; cursor:pointer; padding:0; }
.rcs-tag button:hover { background:var(--accent-softer); }
.rcs-field { display:grid; gap:4px; font-size:12.5px; color:var(--muted); }
.rcs-field input[type="text"], .rcs-field textarea { border:1px solid var(--line); background:var(--raised); color:var(--fg); border-radius:12px; padding:8px 12px; font:inherit; font-size:13.5px; }
.rcs-field textarea { resize:vertical; min-height:72px; }
.rcs-field .err { color:var(--bad); font-size:12px; min-height:1em; }
@media (max-width:640px) {
  .rcs-newcard-head { padding:16px 16px 10px; }
  .rcs-newcard-body { padding:14px 16px 20px; gap:20px; }
  .rcs-newcard-foot { padding:10px 16px calc(12px + env(safe-area-inset-bottom,0px)); grid-template-columns:minmax(0,1fr); }
  .rcs-newcard-foot .rcs-row { justify-content:flex-end; }
  .rcs-starts.auto { grid-template-columns:minmax(0,1fr); }
  .rcs-search { min-width:100%; }
}
@media (prefers-reduced-motion: reduce) { .rcs-start-skel i { animation:none; } }
.rcs-tile[aria-pressed="true"] { border-color:var(--accent); background:var(--accent-softer); }
.rcs-tile b { font-size:13px; }
.rcs-tile span { font-size:11.5px; color:var(--muted); }
.rcs-blist { list-style:none; margin:0; padding:0; display:grid; gap:4px; }
.rcs-blist li { display:flex; align-items:center; gap:6px; border:1px solid var(--line); border-radius:12px; padding:5px 6px 5px 10px; background:var(--raised); }
.rcs-blist li.on { border-color:var(--accent); background:var(--accent-softer); }
.rcs-blist li.off .bn { color:var(--muted); text-decoration:line-through; } /* faint (2.6:1) was too light for a button label */
.rcs-blist .bn { flex:1; min-width:0; border:0; background:transparent; color:var(--fg); text-align:left; cursor:pointer; padding:2px; font:inherit; font-weight:500; font-size:13px; }
.rcs-tog { display:flex; align-items:center; justify-content:space-between; gap:10px; cursor:pointer; padding:2px 0; }
.rcs-tog input { appearance:none; width:36px; height:21px; border-radius:999px; background:var(--line-2); position:relative; cursor:pointer; flex:none; margin:0; transition:background .15s; }
.rcs-tog input::after { content:""; position:absolute; top:3px; left:3px; width:15px; height:15px; border-radius:50%; background:var(--pane); transition:transform .15s; }
.rcs-tog input:checked { background:var(--accent); }
.rcs-tog input:checked::after { transform:translateX(15px); }
.rcs-slider { display:grid; grid-template-columns:minmax(0,1fr) 54px; gap:4px 10px; align-items:center; }
.rcs-slider label { font-size:13px; display:flex; justify-content:space-between; grid-column:1 / -1; }
.rcs-slider output { font-variant-numeric:tabular-nums; font-weight:600; text-align:right; }
.rcs-meter { height:6px; border-radius:999px; background:var(--sunk); overflow:hidden; }
.rcs-meter > i { display:block; height:100%; background:var(--accent); border-radius:999px; }

/* canvas */
.rcs-cbar { display:flex; align-items:center; justify-content:space-between; gap:8px 12px; flex-wrap:wrap; padding:10px 12px; border-bottom:1px solid var(--line); position:relative; }
.rcs-cbar .rcs-row { gap:6px; }
.rcs-cbar .rcs-progress { position:absolute; left:0; right:0; bottom:-1px; }
.rcs-stepper { display:inline-flex; align-items:center; border:1px solid var(--line); border-radius:999px; padding:2px; }
.rcs-stepper button { border:0; background:transparent; color:var(--fg); width:28px; height:28px; border-radius:999px; cursor:pointer; display:grid; place-items:center; }
.rcs-stepper button:hover { background:var(--sunk); }
.rcs-stepper span { padding:0 8px; font-weight:500; font-size:13px; white-space:nowrap; max-width:180px; overflow:hidden; text-overflow:ellipsis; }
.rcs-chip { border:1px solid var(--line); background:var(--raised); color:var(--fg); border-radius:999px; padding:3px 10px; font-size:12.5px; cursor:pointer; display:inline-flex; gap:4px; align-items:center; font:inherit; font-size:12.5px; }
.rcs-chip[aria-pressed="true"] { background:var(--accent-soft); border-color:var(--accent); }
.rcs-chip b { color:var(--warn); }
.rcs-chip.bad b { color:var(--bad); }
.rcs-chip[aria-pressed="true"] b { color:inherit; }
.rcs-cscroll { grid-row:2; grid-column:1; background-color:var(--sunk); background-image:radial-gradient(var(--dot) 1px, transparent 1.2px); background-size:18px 18px; position:relative; }
.rcs-stage { padding:28px 24px 96px; display:flex; gap:20px; justify-content:center; align-items:flex-start; }
.rcs-stage.dim { opacity:.6; transition:opacity .15s; }
.rcs-scalebox { flex:none; position:relative; }
.rcs-scaler { transform-origin:top left; position:absolute; top:0; left:0; }
.rcs-ref { flex:0 1 300px; min-width:0; display:grid; gap:6px; font-size:12px; color:var(--muted); position:sticky; top:12px; }
.rcs-phone { width:390px; max-width:100%; height:760px; border:10px solid var(--bezel); border-radius:46px; overflow:hidden; background:#fff; display:grid; grid-template-rows:26px minmax(0,1fr); flex:none; }
.rcs-phone .notch { background:var(--bezel); width:120px; height:18px; border-radius:0 0 12px 12px; justify-self:center; }
.rcs-phone.pdark { background:#000; }
.rcs-vtool { grid-row:2; grid-column:1; align-self:end; justify-self:center; margin-bottom:14px; z-index:6; display:flex; align-items:center; gap:4px;
  background:var(--pane); border:1px solid var(--line-2); border-radius:999px; padding:4px; max-width:calc(100% - 24px); overflow-x:auto; scrollbar-width:none; }
.rcs-vtool::-webkit-scrollbar { display:none; }
.rcs-vtool .rcs-seg { border-color:transparent; }
.rcs-vsep { width:1px; height:20px; background:var(--line-2); margin:0 2px; flex:none; }
.rcs-zb { border:0; background:transparent; height:30px; min-width:30px; border-radius:999px; cursor:pointer; font-variant-numeric:tabular-nums; font-size:13px; padding:0 8px; color:var(--fg); flex:none; display:inline-grid; place-items:center; font-family:inherit; }
.rcs-zb:hover { background:var(--raised); }
.rcs-zb[aria-pressed="true"] { background:var(--accent-soft); color:var(--accent-text); }
.rcs-zv { min-width:64px; font-weight:600; }
.rcs-tips { margin:12px 12px 0; background:var(--raised); border:1px solid var(--line); border-radius:14px; padding:10px 12px; display:flex; gap:10px 18px; align-items:center; flex-wrap:wrap; font-size:13px; }
.rcs-tips ol { margin:0; padding:0; list-style:none; display:flex; gap:6px 18px; flex-wrap:wrap; flex:1; }
.rcs-tips li { display:flex; gap:8px; align-items:center; }
.rcs-tips li i { font-style:normal; width:20px; height:20px; border-radius:999px; background:var(--accent-soft); color:var(--accent-text); display:grid; place-items:center; font-size:11px; font-weight:700; }
.rcs-notice { margin:12px 12px 0; border-radius:14px; padding:8px 12px; font-size:12.5px; background:var(--accent-softer); border:1px solid var(--accent-soft); display:flex; gap:8px; align-items:center; }
.rcs-notice.warn { background:var(--warn-soft); border-color:transparent; color:var(--warn); }
.rcs-guidebar { grid-row:3; grid-column:1; display:none; align-items:center; gap:8px; padding:10px 12px; border-top:1px solid var(--line); background:var(--pane); }
.rcs-guidebar .gb-t { flex:1; min-width:0; display:grid; }
.rcs-guidebar .gb-t span { font-size:11px; text-transform:uppercase; letter-spacing:.08em; color:var(--accent-text); font-weight:600; }
.rcs-guidebar .gb-t b { font-size:13.5px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.rcs-tl-short { display:none; }
@container (max-width:760px) { .rcs-tl-long { display:none; } .rcs-tl-short { display:inline; } }
@container (max-width:560px) { .rcs-pl { display:none; } }

/* floating bits */
.rcs-scrim { position:fixed; inset:0; background:var(--scrim); z-index:60; }
.rcs-drawer { position:fixed; z-index:61; top:calc(10px + env(safe-area-inset-top,0px)); bottom:calc(10px + env(safe-area-inset-bottom,0px)); display:grid; overflow:hidden; }
.rcs-drawer.left { left:max(10px, env(safe-area-inset-left,0px)); width:min(340px, calc(100vw - 20px)); grid-template-rows:auto minmax(0,1fr) auto; }
.rcs-drawer.right { right:max(10px, env(safe-area-inset-right,0px)); width:min(320px, calc(100vw - 20px)); grid-template-rows:auto minmax(0,1fr); }
.rcs-bubble { position:fixed; z-index:80; max-width:340px; background:var(--fg); color:var(--bg); border-radius:12px; padding:10px 12px; font-size:12.5px; line-height:1.5; }
.rcs-bubble .mono { font-size:11.5px; overflow-wrap:anywhere; }
.rcs-bubble b { font-family:var(--f-display); display:block; margin-bottom:2px; }
.rcs-bubble .ins-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:4px; margin-top:6px; }
.rcs-bubble .ins-grid button { border:1px solid color-mix(in srgb, var(--bg) 30%, transparent); background:transparent; color:inherit; border-radius:999px; padding:5px 9px; font-size:12px; text-align:left; cursor:pointer; font-family:inherit; }
.rcs-bubble .ins-grid button:hover, .rcs-bubble .ins-grid button:focus-visible { background:color-mix(in srgb, var(--bg) 14%, transparent); }
.rcs-hovertag { position:fixed; z-index:81; pointer-events:none; background:var(--accent); color:var(--accent-fg); font-size:12px; font-weight:500; padding:4px 10px; border-radius:999px; white-space:nowrap; }
.rcs-menu { position:fixed; z-index:62; top:calc(58px + env(safe-area-inset-top,0px)); right:max(12px, env(safe-area-inset-right,0px)); width:min(280px, calc(100vw - 24px)); background:var(--pane); border:1px solid var(--line-2); border-radius:16px; padding:6px; display:grid; gap:2px; }
.rcs-menu button { border:0; background:transparent; color:var(--fg); border-radius:999px; padding:9px 12px; text-align:left; cursor:pointer; display:flex; justify-content:space-between; align-items:center; gap:10px; font:inherit; font-size:13.5px; }
.rcs-menu button:hover, .rcs-menu button:focus-visible { background:var(--raised); }
.rcs-menu button:disabled { opacity:.45; cursor:default; }
.rcs-menu button small { color:var(--muted); font-size:12px; }
.rcs-menu hr { border:0; border-top:1px solid var(--line); margin:4px 2px; }
.rcs-palette-wrap { position:fixed; inset:0; z-index:72; display:flex; justify-content:center; align-items:flex-start; padding:calc(12vh + env(safe-area-inset-top,0px)) 16px 16px; pointer-events:none; }
.rcs-palette { pointer-events:auto; width:min(560px, calc(100vw - 32px)); background:var(--pane); color:var(--fg); border:1px solid var(--line-2); border-radius:18px; overflow:hidden; }
.rcs-palette input { width:100%; border:0 !important; border-bottom:1px solid var(--line) !important; border-radius:0 !important; padding:14px 16px !important; font-size:15px; background:transparent !important; }
.rcs-palette input:focus { outline:none; }
.rcs-palette ul { list-style:none; margin:0; padding:6px; max-height:50vh; overflow:auto; }
.rcs-palette li { padding:8px 12px; border-radius:999px; cursor:pointer; display:flex; justify-content:space-between; gap:10px; font-size:13.5px; }
.rcs-palette li small { color:var(--muted); }
.rcs-palette li[aria-selected="true"] { background:var(--accent-soft); }
.rcs-palette .grp { padding:8px 12px 2px; font-size:11px; text-transform:uppercase; letter-spacing:.08em; color:var(--muted); font-weight:600; cursor:default; }
.rcs-dialog-wrap { position:fixed; inset:0; z-index:72; display:grid; place-items:center; padding:20px 16px; pointer-events:none; }
.rcs-dialog { position:relative; pointer-events:auto; width:min(520px, calc(100vw - 32px)); max-height:100%; overflow:auto; background:var(--pane); color:var(--fg); border:1px solid var(--line-2); border-radius:20px; padding:20px; display:grid; gap:14px; }
.rcs-dialog.wide { width:min(720px, calc(100vw - 32px)); }
.rcs-dialog h2 { font-size:19px; }
.rcs-banner { grid-column:1 / -1; border-radius:14px; padding:8px 14px; font-size:13px; display:flex; gap:10px; align-items:center; background:var(--warn-soft); color:var(--warn); }

/* full screen preview */
.rcs-fs { position:fixed; inset:0; z-index:70; background:var(--bg); display:grid; grid-template-rows:auto minmax(0,1fr); }
.rcs-fs-bar { display:flex; align-items:center; gap:8px 12px; flex-wrap:wrap; background:var(--pane); border-bottom:1px solid var(--line); padding:calc(10px + env(safe-area-inset-top,0px)) max(16px, env(safe-area-inset-right,0px)) 10px max(16px, env(safe-area-inset-left,0px)); }
.rcs-fs-title { margin-right:auto; display:grid; min-width:0; }
.rcs-fs-title b { font-family:var(--f-display); font-size:15px; }
.rcs-fs-title span { font-size:12px; color:var(--muted); }
.rcs-fs-keys { font-size:12px; color:var(--muted); display:inline-flex; gap:4px; align-items:center; }
.rcs-fs-body { overflow:auto; overscroll-behavior:contain; background-color:var(--sunk); background-image:radial-gradient(var(--dot) 1px, transparent 1.2px); background-size:18px 18px; padding:24px 24px calc(40px + env(safe-area-inset-bottom,0px)); display:grid; justify-items:center; align-content:start; gap:28px; }
.rcs-fs-item { display:grid; gap:8px; justify-items:center; }
.rcs-fs-page { position:relative; flex:none; }
.rcs-fs-page > .rcs-scaler { position:absolute; top:0; left:0; transform-origin:top left; }
.rcs-fs-cap { font-size:12px; color:var(--muted); }

/* manager */
.rcs-mgrid { display:grid; grid-template-columns:repeat(auto-fill, minmax(260px, 1fr)); gap:14px; align-content:start; }
.rcs-tcard { border:1px solid var(--line); border-radius:16px; overflow:hidden; display:grid; grid-template-rows:auto 1fr; background:var(--pane); }
.rcs-thumb { height:150px; border-bottom:1px solid var(--line); background:#fff; position:relative; overflow:hidden; }
.rcs-thumb > div { transform-origin:top left; position:absolute; top:0; left:0; pointer-events:none; }
.rcs-tcard .tb { padding:12px; display:grid; gap:8px; align-content:start; }
.rcs-tcard h3 { font-size:15px; }
.rcs-tcard.new { border-style:dashed; place-items:center; text-align:center; padding:24px; cursor:pointer; grid-template-rows:auto; min-height:260px; color:var(--muted); background:transparent; font:inherit; }
.rcs-tcard.new:hover { border-color:var(--accent); color:var(--fg); background:var(--accent-softer); }

/* toasts in the studio container: flat, rounded */
.rcs-toaster .Toastify__toast { box-shadow:none !important; border:1px solid var(--line, #E2E8F0); border-radius:16px; }
.rcs-toaster [data-testid="toast-action"] { border-radius:999px !important; }

/* breakpoints (plan 8.1) */
/* The full top bar (brand name, save text, "Search actions", theme label) needs about 1,660 px of content plus gaps,
   so it compacts below 1,800 px; otherwise it wrapped to two rows at 1680 x 1050. */
@media (max-width:1800px) { .rcs-brand > div, .rcs-hide-1660 { display:none !important; } .rcs-name input { width:200px; } }
@media (max-width:1400px) { .rcs-steps .lbl { display:none; } .rcs-steps button { padding-right:4px; } }
@media (max-width:1240px) {
  .rcs-app { grid-template-columns:clamp(280px,27vw,330px) minmax(0,1fr); grid-template-areas:"top top" "rail canvas"; }
  .rcs-app > .rcs-insp { display:none; }
  /* keeps the top bar on one row at 1024 px (it was 33 px too wide) */
  .rcs-top { column-gap:12px; }
  .rcs-name input { width:150px; }
}
@media (min-width:1241px) { .rcs-only-md { display:none !important; } }
@media (min-width:861px) { .rcs-only-narrow { display:none !important; } }
@media (max-width:860px) {
  .rcs-app { grid-template-columns:minmax(0,1fr); grid-template-areas:"top" "canvas"; }
  .rcs-app > .rcs-rail { display:none; }
  .rcs-hide-narrow { display:none !important; }
  .rcs-name input { width:100%; }
  .rcs-name { order:1; flex:1 1 120px; }
  .rcs-actions { order:2; }
  .rcs-steps { margin:0; order:5; width:100%; justify-content:space-between; }
  .rcs-steps button[aria-current="step"] .lbl { display:inline; }
  .rcs-steps button[aria-current="step"] { padding-right:12px; }
  .rcs-top { gap:8px; }
  .rcs-cbar { flex-wrap:nowrap; overflow-x:auto; scrollbar-width:none; justify-content:flex-start; }
  .rcs-cbar::-webkit-scrollbar { display:none; }
  .rcs-cbar > .rcs-row { flex-wrap:nowrap; flex:none; }
  .rcs-guidebar { display:flex; }
  .rcs-tips { display:none !important; }
  .rcs-fs-bar { flex-wrap:nowrap; overflow-x:auto; scrollbar-width:none; }
  .rcs-fs-bar > * { flex:none; }
  .rcs-fs-title { display:none; }
}
/* AI build from the example: option card, stepper, Studio panel */
.rcs-aiopt-wrap { display:flex; align-items:flex-start; gap:6px; }
.rcs-aiopt { flex:1; min-width:0; display:grid; grid-template-columns:auto minmax(0,1fr) auto; gap:12px; align-items:start; text-align:left; font:inherit; color:var(--fg); background:var(--raised); border:1px solid var(--line); border-radius:16px; padding:12px 14px; cursor:pointer; transition:border-color .15s, background .15s; }
.rcs-aiopt:hover { border-color:var(--line-2); }
.rcs-aiopt:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
.rcs-aiopt[aria-pressed="true"] { border-color:var(--accent); background:var(--accent-softer); }
.rcs-aiopt:disabled { opacity:.6; cursor:default; }
.rcs-aiopt .ic { width:32px; height:32px; border-radius:999px; display:grid; place-items:center; background:var(--accent-soft); color:var(--accent-text); }
.rcs-aiopt .tx { display:grid; gap:3px; min-width:0; }
.rcs-aiopt .tx b { font-size:14px; font-weight:600; }
.rcs-aiopt .tx span, .rcs-aiopt .tx small { font-size:12px; line-height:1.45; color:var(--muted); }
.rcs-aiopt .ck { width:22px; height:22px; border-radius:999px; border:1px solid var(--line-2); display:grid; place-items:center; color:var(--accent-fg); }
.rcs-aiopt[aria-pressed="true"] .ck { background:var(--accent); border-color:var(--accent); }
.rcs-aibuild { display:grid; gap:12px; border:1px solid var(--line); border-radius:16px; padding:14px 16px; background:var(--raised); }
.rcs-aibuild.compact { padding:10px 12px; gap:8px; }
.rcs-aibuild-head { display:grid; gap:2px; }
.rcs-aibuild-head b { font-size:15px; font-weight:600; }
.rcs-aibuild-steps { list-style:none; margin:0; padding:0; display:grid; grid-template-columns:repeat(4, minmax(0,1fr)); gap:8px; }
.rcs-aibuild-steps li { display:flex; align-items:center; gap:8px; min-width:0; font-size:12.5px; color:var(--muted); }
.rcs-aibuild-steps li span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.rcs-aibuild-steps li i { flex:none; width:22px; height:22px; border-radius:999px; display:grid; place-items:center; font-style:normal; font-size:11px; font-weight:600; border:1px solid var(--line-2); background:var(--pane); color:var(--muted); }
.rcs-aibuild-steps li.now { color:var(--fg); font-weight:500; }
.rcs-aibuild-steps li.now i { border-color:var(--accent); color:var(--accent-text); background:var(--accent-softer); }
.rcs-aibuild-steps li.done i { background:var(--accent); border-color:var(--accent); color:var(--accent-fg); }
.rcs-aibuild-bar { height:6px; border-radius:999px; background:var(--sunk); overflow:hidden; }
.rcs-aibuild-bar span { display:block; height:100%; border-radius:999px; background:var(--accent); transition:width .4s ease; }
.rcs-aibuild-foot { display:flex; align-items:center; justify-content:space-between; gap:8px; }
.rcs-aibuild-foot .rcs-hint { font-variant-numeric:tabular-nums; }
.rcs-newcard-building { display:grid; gap:16px; max-width:720px; width:100%; margin:24px auto; }
.rcs-newcard-building-img { max-height:320px; width:auto; max-width:100%; justify-self:center; border:1px solid var(--line); border-radius:14px; background:#fff; opacity:.9; }
.rcs-built { margin:12px 12px 0; border:1px solid var(--accent-soft); background:var(--accent-softer); border-radius:16px; padding:12px 14px; display:grid; gap:10px; }
.rcs-built > .rcs-aibuild { border:0; padding:0; background:transparent; }
.rcs-built.failed { border-color:var(--line-2); background:var(--raised); }
.rcs-built-head { display:flex; flex-wrap:wrap; align-items:center; gap:6px 8px; color:var(--accent-text); }
.rcs-built-head b { color:var(--fg); font-size:14px; font-weight:600; }
.rcs-built-head .grow { flex:1 1 auto; }
.rcs-built-cols { display:grid; grid-template-columns:repeat(2, minmax(0,1fr)); gap:12px 20px; }
.rcs-built-cols h4 { margin:0 0 4px; font-size:12px; font-weight:600; text-transform:uppercase; letter-spacing:.06em; color:var(--muted); }
.rcs-built-cols ul { list-style:none; margin:0; padding:0; display:grid; gap:4px; }
.rcs-built-cols li { display:flex; align-items:flex-start; gap:6px; font-size:12.5px; line-height:1.45; }
.rcs-built-cols li svg { flex:none; margin-top:3px; color:var(--accent-text); }
.rcs-built-cols li.chk svg { color:var(--warn); }
.rcs-built-link { flex:none; margin-left:auto; border:1px solid var(--line); background:var(--pane); color:var(--accent-text); border-radius:999px; padding:1px 10px; font:inherit; font-size:11.5px; cursor:pointer; white-space:nowrap; }
.rcs-built-link:hover, .rcs-built-link:focus-visible { border-color:var(--accent); }
.rcs-buildbox { display:grid; gap:8px; }
.rcs-buildconfirm { display:grid; gap:6px; border:1px solid var(--line-2); border-radius:14px; padding:10px 12px; background:var(--raised); }
@media (max-width: 860px) {
  .rcs-built-cols { grid-template-columns:minmax(0,1fr); }
  .rcs-aibuild-steps { grid-template-columns:repeat(2, minmax(0,1fr)); }
}
@media (prefers-reduced-motion: reduce) { .rcs-root *, .rcs-root *::before, .rcs-root *::after { transition:none !important; animation:none !important; } }
`;
