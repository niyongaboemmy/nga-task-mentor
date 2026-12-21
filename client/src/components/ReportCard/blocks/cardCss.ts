/**
 * Styles of the printed card (.rc-card) and the phone card (.rc-mcard),
 * ported from the prototype. The card is the school's document: always light
 * paper whatever the app theme, coloured by the brand kit through CSS
 * variables set by ReportCardView. Editing affordances (outlines, hover
 * lines, block toolbars) only apply under .editing.
 */
export const CARD_CSS = `
.rc-card { --ink:#111827; --rule:#1F2937; --navy:#16324F; --band:color-mix(in srgb, var(--navy) 11%, #fff); --band-2:color-mix(in srgb, var(--navy) 17%, #fff);
  --f-display:"Space Grotesk","Segoe UI",system-ui,sans-serif; --f-body:Inter,"Segoe UI",system-ui,sans-serif; --f-mono:"JetBrains Mono",ui-monospace,Menlo,monospace;
  color-scheme:light; background:#FFFFFF; color:var(--ink); position:relative; padding:26px 30px; display:grid; grid-template-columns:minmax(0,1fr); gap:var(--gap,12px); font-size:11px; line-height:1.3; overflow:hidden; box-sizing:border-box; text-align:left; }
.rc-card *, .rc-card *::before, .rc-card *::after { box-sizing:border-box; }
.rc-card.portrait { width:794px; min-height:1123px; }
.rc-card.landscape { width:1123px; min-height:794px; }
.rc-card.serif { font-family:"Times New Roman",Tinos,Georgia,serif; }
.rc-card.sans { font-family:var(--f-body); }
.rc-card table, .rc-card th, .rc-card td { color:inherit; }
.rc-card > .blk { position:relative; border-radius:4px; min-width:0; }
.rc-card .wm { position:absolute; inset:0; display:grid; place-items:center; font:700 120px/1 var(--f-display); color:var(--navy); transform:rotate(-24deg); pointer-events:none; letter-spacing:.1em; overflow:hidden; }
.rc-card .crest { color:var(--navy); flex:none; }
.rc-card .logo-slot { display:inline-flex; }
.rc-card .logo-img { display:block; object-fit:contain; object-position:center; flex:none; }
.rc-card .gov .logo-img { object-position:right top; }
.rc-card .hd.cca { display:grid; grid-template-columns:1fr 1fr 1fr; align-items:center; gap:12px; }
.rc-card .cca-l { display:flex; align-items:center; gap:12px; }
.rc-card .cca-name { font-size:19px; font-weight:700; color:var(--navy); line-height:1.15; max-width:230px; font-family:var(--head-font,inherit); }
.rc-card .tag { font-size:10px; letter-spacing:.06em; margin-top:4px; }
.rc-card .cca-c { text-align:center; font-size:11.5px; line-height:1.6; }
.rc-card .acc { justify-self:end; width:220px; height:58px; border:1.5px dashed #9AA9BC; border-radius:6px; display:grid; place-items:center; text-align:center; color:#6B7A90; font-size:11px; }
.rc-card .acc-img { justify-self:end; max-height:66px; max-width:240px; object-fit:contain; }
.rc-card .hd.gov { display:flex; justify-content:space-between; align-items:flex-start; padding-bottom:8px; }
.rc-card .gov-l { line-height:1.55; font-size:10.5px; }
.rc-card .hd.oft { border:var(--bx-w,1px) var(--bx-style,solid) var(--rule); }
.rc-card .oft-top { display:flex; justify-content:space-between; align-items:center; gap:12px; padding:10px 12px; font-size:10.5px; line-height:1.55; }
.rc-card .oft-ttl { border-top:var(--bx-w,1px) var(--bx-style,solid) var(--rule); background:var(--band); color:var(--navy); text-align:center; padding:10px 12px; font-weight:700; font-size:max(var(--title-size,14px),17px); text-transform:var(--title-case,none); font-family:var(--head-font,inherit); letter-spacing:.06em; line-height:1.15; }
.rc-card .oft-q { display:grid; grid-template-columns:1fr 1fr; border-top:var(--bx-w,1px) var(--bx-style,solid) var(--rule); font-size:10.5px; font-weight:700; line-height:1.55; }
.rc-card .oft-q > div { padding:8px 12px; display:grid; align-content:center; }
.rc-card .oft-q > div + div { border-left:var(--bx-w,1px) var(--bx-style,solid) var(--rule); }
.rc-card .hd.ctr { display:grid; justify-items:center; text-align:center; gap:2px; padding-bottom:8px; }
.rc-card .ctr-name { font-size:20px; font-weight:700; color:var(--navy); font-family:var(--head-font,inherit); }
.rc-card .ctr-contacts { font-size:10px; color:#374151; }
.rc-card .ttl { text-align:var(--title-align,center); font-weight:700; font-size:var(--title-size,14px); text-transform:var(--title-case,none); font-family:var(--head-font,inherit); letter-spacing:.04em; padding-bottom:8px; }
.rc-card .rl { position:relative; margin-top:4px; }
.rc-card .rl::after { content:""; position:absolute; left:0; right:0; top:-7px; bottom:-7px; }
.rc-card .rl-off { border-top:0; height:0; }
.rc-card .idn { display:grid; grid-template-columns:1fr 1fr; gap:4px 30px; font-size:10.5px; }
.rc-card .idn > div > span, .rc-card .qual span { font-weight:700; }
.rc-card .qual { display:grid; grid-template-columns:1fr 1fr; gap:3px 30px; font-size:10px; border:var(--bx-w,1px) var(--bx-style,solid) var(--rule); border-radius:var(--bx-r,0px); padding:6px 8px; }
.rc-card table.res { width:100%; border-collapse:collapse; font-size:10px; }
.rc-card table.res th, .rc-card table.res td { border:var(--tb-w,1px) var(--tb-style,solid) var(--rule); padding:3px 4px; }
.rc-card table.res thead th { background:var(--band); font-weight:700; text-align:center; }
.rc-card table.res th small { display:block; font-weight:400; font-size:.82em; }
.rc-card table.res th.subj, .rc-card table.res td.subj { text-align:left; white-space:nowrap; }
.rc-card table.res td.n { text-align:center; font-variant-numeric:tabular-nums; white-space:nowrap; }
.rc-card table.res:not(.dense) td.n { min-width:4.4em; }
.rc-card table.res td.an { background:#F7F9FC; }
.rc-card table.res td.mu { color:#9CA3AF; }
.rc-card table.res td.bad { color:#B42318; font-weight:700; }
.rc-card table.res td.ne, .rc-card table.res th.ne { background:#F1F3F6; font-size:8.5px; }
.rc-card table.res td.cmt, .rc-card table.res th.cmt { min-width:15em; }
.rc-card table.res td.cmt { font-size:9.5px; }
.rc-card table.res td.tch { font-size:.9em; text-transform:uppercase; }
.rc-card table.res tr.band td { background:var(--band-2); font-weight:700; }
.rc-card table.res tr.band i { font-weight:400; }
.rc-card table.res tr.sumrow td { background:var(--band); font-weight:700; }
.rc-card table.res td.tc { font-size:9px; font-weight:400; text-align:left; }
.rc-card table.res.dense { font-size:8.4px; }
.rc-card table.res.dense th, .rc-card table.res.dense td { padding:2px; }
.rc-card.striped table.res tbody tr:not(.band):not(.sumrow):nth-child(even) td { background:var(--stripe,color-mix(in srgb, var(--navy) 5%, #fff)); }
.rc-card.borders-h table.res th, .rc-card.borders-h table.res td { border-left-color:transparent; border-right-color:transparent; }
.rc-card.borders-none table.res th, .rc-card.borders-none table.res td { border-color:transparent; border-bottom-color:color-mix(in srgb, var(--rule) 30%, #fff); }
.rc-card .dec { border:calc(var(--bx-w,1px) * 1.5) var(--bx-style,solid) var(--rule); border-radius:var(--bx-r,0px); padding:8px 12px; display:flex; gap:16px; align-items:center; justify-content:space-between; }
.rc-card .dec.st { justify-content:flex-start; }
.rc-card .decv { font-weight:700; }
.rc-card .gsrow { display:flex; gap:14px; align-items:stretch; }
.rc-card table.gs { border-collapse:collapse; flex:1; font-size:10px; }
.rc-card table.gs th, .rc-card table.gs td { border:var(--bx-w,1px) var(--bx-style,solid) var(--rule); padding:3px 6px; text-align:center; }
.rc-card .gs-sigs { display:flex; gap:18px; }
.rc-card .sigs { display:flex; gap:30px; justify-content:space-between; padding-top:6px; }
.rc-card .sig { position:relative; display:grid; gap:3px; min-width:150px; font-size:10px; }
.rc-card .sigt { font-weight:700; }
.rc-card .sig-img { height:34px; max-width:160px; object-fit:contain; object-position:left; }
.rc-card .stamp { position:absolute; right:-12px; top:-10px; width:74px; height:74px; object-fit:contain; opacity:.85; }
.rc-card .key { text-align:center; font-size:10px; }
.rc-card .panel { border:var(--bx-w,1px) var(--bx-style,solid) var(--rule); border-radius:var(--bx-r,0px); padding:6px 8px; font-size:10px; display:grid; gap:2px; }
.rc-card .panel .ph { font-weight:700; font-size:10px; letter-spacing:.03em; }
.rc-card .cmts { display:grid; grid-template-columns:1fr 1fr; gap:10px; }
.rc-card .cbox { border:var(--bx-w,1px) var(--bx-style,solid) var(--rule); border-radius:var(--bx-r,0px); padding:6px 8px; min-height:52px; font-size:10px; display:grid; gap:3px; align-content:start; }
.rc-card .cbox .ph { font-weight:700; }
.rc-card .att-row { display:flex; gap:18px; flex-wrap:wrap; }
.rc-card .attr-grid { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:2px 18px; }
.rc-card .attr-grid span { color:#374151; }
.rc-card .nxt { font-size:10.5px; }
.rc-card .cf { grid-template-columns:minmax(0,1fr); }
.rc-card .cf.cf-2 { grid-template-columns:1fr 1fr; column-gap:30px; }
.rc-card .ver { display:flex; gap:12px; align-items:center; font-size:9.5px; }
.rc-card .ver-center { justify-content:center; }
.rc-card .ver-right { flex-direction:row-reverse; text-align:right; }
.rc-card .ver .qr { flex:none; display:block; }
.rc-card .qr-missing { display:grid; place-items:center; border:1px dashed #9AA9BC; font-size:8px; color:#6B7280; text-align:center; padding:4px; }
.rc-card .ver-t { display:grid; gap:2px; }
.rc-card .ver-t > b { font-size:10.5px; }
.rc-card .ver-url { font-family:var(--f-mono); font-size:8.5px; color:#374151; overflow-wrap:anywhere; }
.rc-card .ftr { text-align:center; font-size:9px; }
.rc-card .note { font-size:10px; color:#6B7280; font-style:italic; }
/* page styles */
.rc-card.style-modern { --rule:#B8C4D4; }
.rc-card.style-modern .ttl { color:var(--navy); }
.rc-card.style-modern table.res thead th { color:var(--navy); }
.rc-card.style-compact { font-size:10px; gap:8px; padding:20px 24px; }
.rc-card.style-compact table.res { font-size:9px; }
.rc-card.style-compact table.res th, .rc-card.style-compact table.res td { padding:2px 3px; }
/* editing affordances */
.rc-card.editing [data-edit] { border-radius:2px; }
.rc-card.editing [data-edit]:hover { outline:1px dashed #60A5FA; outline-offset:1px; cursor:text; }
.rc-card.editing [contenteditable="true"] { outline:2px solid #2563EB !important; outline-offset:2px; background:#fff; cursor:text; }
.rc-card [data-x] { cursor:help; }
.rc-card.editing [data-x]:hover { background:#E3ECFB; }
.rc-card.editing th[data-col] { cursor:pointer; }
.rc-card.editing th[data-col]:hover { background:color-mix(in srgb, #2563EB 16%, var(--band)); }
.rc-card [data-col].colsel { background:#D9E6FB !important; }
.rc-card.editing > .blk:hover { outline:1px dashed #93C5FD; outline-offset:4px; }
.rc-card > .blk.sel { outline:2px solid #2563EB !important; outline-offset:4px; }
.rc-card > .blk.drop-before::before, .rc-card > .blk.drop-after::after { content:""; position:absolute; left:0; right:0; height:3px; background:#2563EB; border-radius:3px; }
.rc-card > .blk.drop-before::before { top:-8px; }
.rc-card > .blk.drop-after::after { bottom:-8px; }
.rc-card .btool { position:absolute; top:-15px; right:0; display:none; gap:2px; background:#2563EB; border-radius:999px; padding:2px 4px; z-index:5; align-items:center; font-family:var(--f-body); }
.rc-card .btool button, .rc-card .btool [data-drag] { border:0; background:transparent; color:#fff; width:22px; height:22px; border-radius:999px; cursor:pointer; font-size:12px; display:grid; place-items:center; padding:0; }
.rc-card .btool [data-drag] { cursor:grab; }
.rc-card .btool button:hover, .rc-card .btool button:focus-visible { background:rgba(255,255,255,.2); outline:none; }
.rc-card .btool em { color:#fff; font-style:normal; font-size:10.5px; padding:0 6px 0 4px; white-space:nowrap; }
.rc-card.editing > .blk:hover .btool, .rc-card > .blk.sel .btool, .rc-card .blk:focus-within .btool { display:flex; }
.rc-card .ins { position:absolute; left:50%; bottom:-17px; transform:translateX(-50%); width:22px; height:22px; border-radius:999px; border:1px solid #2563EB; background:#fff; color:#2563EB; cursor:pointer; z-index:4; display:none; font-size:14px; line-height:1; padding:0; }
.rc-card.editing > .blk:hover .ins, .rc-card .ins:focus-visible { display:block; }
.rc-card.problems td.mu { background:#FFF0C7; }
.rc-card.problems td.drafted { background:#FFF7DE; }
.rc-card.problems td.bad { background:#FDE3E1; }
.rc-card.editing [data-asset] { cursor:pointer; }
.rc-card.editing [data-asset]:hover { outline:1px dashed #60A5FA; outline-offset:3px; }
.rc-card.editing .rl-off { border-top:1px dashed #93C5FD; }
.rc-card .rl.lnhov, .rc-card .rl.lnsel { border-top-color:#2563EB !important; }
.rc-card .rl-off.lnhov, .rc-card .rl-off.lnsel { border-top:2px dashed #2563EB; }
.rc-card table.lnhov th, .rc-card table.lnhov td, .rc-card table.lnsel th, .rc-card table.lnsel td { border-color:#2563EB !important; }
.rc-card [data-lines="box"].lnhov, .rc-card [data-lines="box"].lnsel { border-color:#2563EB !important; }
.rc-card.lnhover-on { cursor:pointer; }
@media print { .rc-card { width:auto !important; min-height:0 !important; } .rc-card .btool, .rc-card .ins { display:none !important; } }

/* phone card (learners and parents) */
.rc-mcard { --navy:#16324F; --f-display:"Space Grotesk","Segoe UI",system-ui,sans-serif; color-scheme:light; font-family:Inter,"Segoe UI",system-ui,sans-serif; color:#111827; background:#F4F6FA; min-height:100%; font-size:13px; text-align:left; }
.rc-mcard .mtop { background:var(--navy); color:#fff; padding:14px 16px 34px; }
.rc-mcard .mlogo { height:34px; display:block; margin-bottom:8px; background:#fff; border-radius:8px; padding:3px; }
.rc-mcard .mschool { font-weight:700; font-family:var(--f-display); font-size:16px; }
.rc-mcard .mttl { font-size:11px; letter-spacing:.08em; opacity:.85; margin-top:2px; }
.rc-mcard .mhero { background:#fff; margin:-22px 12px 0; border-radius:16px; padding:14px; display:grid; gap:2px; border:1px solid #E2E8F0; }
.rc-mcard .mlearner { font-weight:700; font-size:16px; }
.rc-mcard .mmeta { font-size:12px; color:#64748B; }
.rc-mcard .mbig { font:700 40px/1 var(--f-display); color:var(--navy); margin-top:8px; }
.rc-mcard .mbig small { font-size:18px; }
.rc-mcard .mbigl { font-size:12px; color:#64748B; }
.rc-mcard .mchips { display:flex; gap:6px; flex-wrap:wrap; margin-top:8px; }
.rc-mcard .mchip2 { font-size:11.5px; padding:3px 9px; border-radius:999px; background:color-mix(in srgb, var(--navy) 10%, #fff); color:var(--navy); font-weight:500; }
.rc-mcard .mchip2.strong { background:var(--navy); color:#fff; }
.rc-mcard .mlist { padding:10px 12px 4px; display:grid; gap:8px; }
.rc-mcard .mgrp { font-size:11px; text-transform:uppercase; letter-spacing:.07em; color:#64748B; font-weight:600; margin-top:6px; }
.rc-mcard .msub { background:#fff; border:1px solid #E2E8F0; border-radius:14px; padding:10px 12px; display:grid; gap:6px; }
.rc-mcard .mrow { display:flex; justify-content:space-between; gap:10px; align-items:center; }
.rc-mcard .mname { font-weight:600; }
.rc-mcard .mteach { font-size:11px; color:#64748B; }
.rc-mcard .mval { display:flex; align-items:center; gap:8px; font:600 18px/1 var(--f-display); white-space:nowrap; }
.rc-mcard .mval small { font-size:11px; color:#64748B; font-family:inherit; font-weight:400; }
.rc-mcard .mgrade { min-width:30px; height:30px; border-radius:999px; background:var(--navy); color:#fff; display:grid; place-items:center; font-size:13px; padding:0 6px; }
.rc-mcard .mgrade.low { background:#FDE3E1; color:#B42318; }
.rc-mcard .mterms { display:flex; gap:6px; flex-wrap:wrap; }
.rc-mcard .mterms span { font-size:11.5px; background:#F1F5F9; border-radius:999px; padding:2px 8px; color:#475569; }
.rc-mcard .mterms b { color:#111827; }
.rc-mcard .mfoot { display:flex; gap:8px; }
.rc-mcard .mca { font-size:11.5px; color:#64748B; }
.rc-mcard .mcm { margin:0; font-size:12.5px; color:#334155; border-top:1px solid #EEF2F6; padding-top:6px; }
.rc-mcard .mver { margin:6px 12px 0; background:#fff; border:1px solid #E2E8F0; border-radius:14px; padding:10px 12px; display:flex; gap:12px; align-items:center; font-size:12px; }
.rc-mcard .mver .qr { flex:none; border-radius:6px; }
.rc-mcard .mver div { display:grid; gap:2px; }
.rc-mcard .mver span { color:#64748B; font-size:11.5px; }
.rc-mcard .mfoot2 { text-align:center; font-size:11px; color:#94A3B8; padding:12px 16px 20px; }
.rc-mcard.pdark { color-scheme:dark; background:#000; color:#F1F5F9; }
.rc-mcard.pdark .mhero, .rc-mcard.pdark .msub, .rc-mcard.pdark .mver { background:#12151C; border-color:rgba(255,255,255,.07); }
.rc-mcard.pdark .mmeta, .rc-mcard.pdark .mbigl, .rc-mcard.pdark .mteach, .rc-mcard.pdark .mca, .rc-mcard.pdark .mval small, .rc-mcard.pdark .mgrp, .rc-mcard.pdark .mfoot2, .rc-mcard.pdark .mver span { color:#94A3B8; }
.rc-mcard.pdark .mbig { color:color-mix(in srgb, var(--navy) 45%, #fff); }
.rc-mcard.pdark .mchip2 { background:color-mix(in srgb, var(--navy) 35%, #12151C); color:#F1F5F9; }
.rc-mcard.pdark .mchip2.strong { background:var(--navy); color:#fff; }
.rc-mcard.pdark .mterms span { background:#1A1E27; color:#CBD5E1; }
.rc-mcard.pdark .mterms b { color:#F1F5F9; }
.rc-mcard.pdark .mcm { color:#CBD5E1; border-top-color:rgba(255,255,255,.07); }
.rc-mcard.pdark .mgrade.low { background:rgba(239,68,68,.15); color:#F87171; }
`;
