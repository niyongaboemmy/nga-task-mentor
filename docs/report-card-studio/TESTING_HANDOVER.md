# Report Card Studio: testing handover

Testing was deferred until every phase was built. Nothing below has been run as a test suite. What *was* run during development:

- `cd server && npx tsc --noEmit -p tsconfig.json`: clean.
- `cd client && npx tsc --noEmit -p tsconfig.app.json`: clean. `npx vite build`: builds.
- `node scripts/sync-report-card-engine.cjs --check`: vendored copies up to date.
- `node scripts/report-card-engine-checks.cjs`: 17 / 17 prototype checks pass.
- `node client/src/features/reportCardStudio/guide/help/build-help.cjs --check`: help index up to date.
- Throwaway scripts (deleted) by the developers: engine vs legacy maths on 39,314 subject cells and 24,228 class values (0 mismatches); QR encoder module-for-module identical to the `qrcode` package; PDF smoke renders of all presets; undo/redo patch round trip; JSON Patch, image sniffing, SVG refusal, quiet hours.

Nothing has been run against a database, a browser or a real tenant.

## Environment

- Test DB: MAMP MySQL 5.7 on port 8889 (mind the FD_SETSIZE trap behind bogus "Connection lost" failures). Run server jest with `TZ=UTC`.
- Apply `server/migrations/20261201100000-report-card-studio.js` (or the SQL file) to the test DB, then run the conversion CLI.
- Turn the Studio on: `PUT /api/report-card-templates/flags {"studio_enabled": true}`.
- Use invented learner and staff names only (never real ones from screenshots).
- Check every UI scenario in **light and dark** and at the responsive matrix of plan 8.1 (1440×900, 1280×800, 1024×768, 860 px, 390×844): the page never scrolls, only panes do.

Global UI rules to check on every screen: blue only (no violet / indigo / purple / sky / cyan), no shadows, no left/top accent strips, every button rounded-full, a skeleton or spinner for every API call (shown after 150 ms, kept at least 300 ms, no layout shift), a toast for every action outcome (Undo where reversible, a recovery action on errors), info icons on the plan section 9 terms, reduced motion respected, everything reachable by keyboard.

---

## Phase 1: engine and parity

| # | Test | Expected |
|---|---|---|
| 1.1 | Wire `runChecks()` into jest | every row passes; `rows.length === CHECK_COUNT` (17) |
| 1.2 | Operator unit tests (absent, exempt, not enrolled, partial weights, ties, empty cards) | 100% operators covered, ≥ 90% lines |
| 1.3 | Golden parity: build documents with `ENGINE_V2=off` and `on` on real anonymised cohorts (Normal, TVET, TVET final term with frozen earlier terms) | identical documents (0 diffs) |
| 1.4 | Adapter: an earlier term that is a snapshot built with the Normal builder | no crash; legacy served on any error |
| 1.5 | Shadow mode log | at most 50 `[engine-v2] diff` lines per build plus one summary |
| 1.6 | CI: `node scripts/sync-report-card-engine.cjs --check` | exits 1 when a vendored copy is edited |

## Phase 2: data model and conversion

| # | Test | Expected |
|---|---|---|
| 2.1 | Apply SQL twice on MySQL 5.7 and 8.4 | idempotent, no errors; reserved words backticked |
| 2.2 | Category columns now VARCHAR(16) | existing ENUM values kept |
| 2.3 | Conversion CLI `--dry-run`, then real run, then again | one "School card" v1 per tenant, bound to the whole school, brand row created; second run reports drift only |
| 2.4 | Existing cards after conversion with the Studio on | render exactly as before (v1 is not attached as `studio`) |
| 2.5 | `resolveTemplate` order | class group > grade > programme > school; own kind beats "any"; archived and unpublished ignored |
| 2.6 | Caches | keys use `tk()`; tenant A's template never resolves for tenant B |

## Phase 3: template API, validation, permissions, audit

| # | Test | Expected |
|---|---|---|
| 3.1 | Permission matrix for every route (no perm, STAFF, APPROVE, MANAGE) | as in `api.md`; 403 `FORBIDDEN` otherwise |
| 3.2 | Flag off | every gated route 404 `FEATURE_DISABLED`; `/flags`, `/onboarding`, verify still answer |
| 3.3 | Two editors save the same draft | second gets 409 `CONFLICT` with `details.server`; missing `If-Match` → 428 |
| 3.4 | Draft with `name` taken | 409 `NAME_TAKEN`, draft not saved, Studio shows an error (not the conflict dialog) |
| 3.5 | Publish with blockers / no binding | 422 `BLOCKERS` (all issues) / `NO_BINDING`; versions number 1, 2, 3; `unchanged` when identical |
| 3.6 | Bindings move a scope from another template | `moved` lists it; both templates updated in one transaction |
| 3.7 | Archive a template used by an open cycle | 409 `IN_USE_BY_OPEN_CYCLE` |
| 3.8 | Upload fuzzing: wrong type renamed `.png`, SVG with `<script>`, `onload=`, `foreignObject`, entity, external href, 10 MB file, 5000 px image | 415 / 422 `UNSAFE_SVG` / 413 |
| 3.9 | Same image twice | second answer `deduped: true` |
| 3.10 | Signed asset URL with another tenant's `tid`, expired `exp`, edited `sig` | 403 |
| 3.11 | Delete an asset used by the brand or a live version | 409 `ASSET_IN_USE`; restore brings it back |
| 3.12 | Definitions with HTML / control characters / unknown tokens / data-URL images | V14 / V16 issues; never stored as images |
| 3.13 | Rate limits | uploads 20/h, dry runs 30/h, imports 30/h, verify 60/min per IP → 429 `RATE_LIMITED` |
| 3.14 | Audit | every create, draft save, publish, restore, binding, archive, asset and flag change has a `report_card_template_audit` row |
| 3.15 | Onboarding | GET null at first; PUT valid state round-trips; >1 KB or wrong shape refused; one user cannot read another's |
| 3.16 | Sample with `term=2` and `term=Term 2` | same term chosen; response includes `school` |

## Phase 4: block library and renderers

| # | Test | Expected |
|---|---|---|
| 4.1 | Golden images: each preset × termly / annual × screen / PDF (pdftoppm) | ≤ 0.5% pixel diff |
| 4.2 | Decode the QR (jsQR / zbar) on screen, phone and PDF | the verification URL |
| 4.3 | Class pack, 40+ learners | ≤ 150 MB, ≤ 12 s, progress reported |
| 4.4 | Page-split table | a group band never ends a page; header repeats |
| 4.5 | Mixed Studio + legacy pack through `renderClassReportCardsPdf` | both render with their own page size |
| 4.6 | `sliceResultForStudent` | no other learner's marks or ranks; "of N" kept |
| 4.7 | Real card not approved | `PROVISIONAL` watermark, no QR on screen, QR slot note in PDF; approved card shows its own code; pre-Studio approved card falls back to the legacy link |
| 4.8 | Studio template bound to a class, Studio on | workbench preview, student and parent view and PDF all show the Studio card; the converted v1 still shows the legacy card |

## Phase 5: shell and design system

| # | Test | Expected |
|---|---|---|
| 5.1 | Autosave (vitest, fake timers) | debounce 800 ms; retries at 2, 5, 15 s; then the IndexedDB queue; syncs on `online` |
| 5.2 | Conflict dialog | Keep mine / Use theirs / Copy mine to a new draft |
| 5.3 | 403 during a save | Studio turns read-only |
| 5.4 | Undo / redo | 100 deep; slider drags merge into one step |
| 5.5 | Responsive matrix and both themes | no page scroll, one-row bars, card inside; drawers at ≤ 1240 / ≤ 860 px |
| 5.6 | `useDelayedFlag`, skeletons | no flash under 150 ms, at least 300 ms once shown |
| 5.7 | Flag fetch (`GET /flags`) | the manager appears with the Studio on, the old page with it off |

## Phase 6: guided steps and on-card editing

| # | Test | Expected |
|---|---|---|
| 6.1 | Preset choice + Undo; smart start applies as one undo with its change list | as described |
| 6.2 | Sliders | always sum to 100; V1 / V4 / V5 / V10 / V11 inline errors and their fixes |
| 6.3 | Parts editor | V2 code pattern and duplicates, V3 unknown reads |
| 6.4 | Block list | pointer and keyboard reorder, Alt+arrows, required blocks cannot be hidden |
| 6.5 | Column panel | formats; showing the position turns ranking on |
| 6.6 | Double click on a block | opens its settings |
| 6.7 | Publish step checklist, dry-run panel states, binding chips (success with Undo, failure with Retry) | as described |
| 6.8 | Full screen | lazy pages; ← → [ ] Home End + − 0 P Esc |
| 6.9 | Design step shows the brand kit once (no duplicate colours group); "Open the brand kit" scrolls to it | |
| 6.10 | Rewrite the stale `ReportCardBuilder` tests | green |

## Phase 7: brand kit, assets, lines, QR, phone

| # | Test | Expected |
|---|---|---|
| 7.1 | Contrast guard (`guardFor`) and its one-click fixes | below 4.5:1 / 3:1 flagged |
| 7.2 | Scope inheritance | school → card override → reset → "follow the school brand again" |
| 7.3 | Upload errors mapped (UNSUPPORTED_TYPE, TOO_LARGE, UNSAFE_SVG, RATE_LIMITED, NETWORK) | inline + toast, Try again / Choose another |
| 7.4 | `prepareImage` | resize to 1600 px, 2 MB fallback, SVG early check |
| 7.5 | Lines | thickness 0 hides with a dashed guide while editing; hide / show / default |
| 7.6 | QR block missing or hidden | blocker callout; "Add the QR block" fixes it |
| 7.7 | Brand change in school scope | all cards of the school change; card overrides stay local |

## Phase 8: manager, versions, bindings, publish

| # | Test | Expected |
|---|---|---|
| 8.1 | Manager states | skeleton, error with Retry, empty, archived toggle |
| 8.2 | Duplicate / archive / restore with Undo | |
| 8.3 | Bindings dialog | move confirmation lists classes and open cycles; Undo restores every template involved |
| 8.4 | Versions drawer | compare two versions or version vs draft; restore with Undo |
| 8.5 | Publish dialog | BLOCKERS with fixes, NO_BINDING disables Publish, CONFLICT / 428 sticky toast, `unchanged`, check mark, top-bar status flips at once |
| 8.6 | Notifications | published / restored / archived / binding moved / image changed / stale draft reach the bell, grouped one per class per person per day |
| 8.7 | No approved card changes after a publish or restore | snapshot payload identical |

## Phase 9: data entry and missing data

| # | Test | Expected |
|---|---|---|
| 9.1 | Requirement derivation per preset (Normal, TVET, Cambridge; termly / annual) | matches plan 11.1 |
| 9.2 | Grid keyboard: arrows, Tab wrap, F2, type-to-replace, Shift range, ⌘C / ⌘V preview, ⌘D, Delete, ⌘Z | |
| 9.3 | Autosave: 600 ms debounce, 2 / 5 / 15 s retries, 409 resend vs conflict, CARD_LOCKED, INVALID_VALUES partial saves | |
| 9.4 | V22 values (numbers with comma decimals, dates DD/MM/YYYY, select options), V24 duplicate comments, V25 attendance | |
| 9.5 | Import dry run with bad rows, then commit and Undo | |
| 9.6 | Gate (V23): submit / approve with missing items | 422 `MISSING_REQUIRED_DATA` (all) or per-card results; banner links filter the grid; waiver unblocks |
| 9.7 | Client gate mirrors server `missingRequiredFor` | same failures |
| 9.8 | Reminders with fake timers (`stageFor`, `quietHoursEnd`, `groupKey`) | 3 d / 1 d / 48 h escalation; nothing 20:00–07:00 |
| 9.9 | Reminder link `/report-cards?cycle=<id>&missing=1` | opens that class's grid filtered to missing items |
| 9.10 | AI drafts | follow the AI usage control; count as missing until approved; 403 / 429 stop the batch |
| 9.11 | Phone entry at 390×844 | one learner at a time, swipe |
| 9.12 | Class list completeness chip | appears once the cycle has an id |

## Phase 10: guide

| # | Test | Expected |
|---|---|---|
| 10.1 | Welcome appears once per user (browser + `/onboarding`) | merged; furthest stop never goes back |
| 10.2 | Tour at 1440×900, 1024×768, 390×844, both themes | 9 stops; missing target skipped with a toast; "Do it for me" works; Esc ends |
| 10.3 | Help (`?`) | search highlights; `openHelp("marks/year")` scrolls to `#year`; Esc back, Esc close |
| 10.4 | Every InfoTip "Learn more" | opens the right article and heading |
| 10.5 | CI: `build-help.cjs --check` | fails when articles change without a rebuild |
| 10.6 | Usability test with 3 admins | ≥ 2 of 3 finish setup in ≤ 30 min without help |

## Phase 11: hardening

| # | Test | Expected |
|---|---|---|
| 11.1 | axe-core + manual screen reader on Studio, manager, dialogs, tour, data grid, verify page | 0 serious / critical |
| 11.2 | Lighthouse | ≥ 95 accessibility |
| 11.3 | Performance budgets (plan 15) | Studio JS ≤ 180 KB gzip excluding the engine (the current `StudioPage` chunk is about 90 KB gzip), edit → paint ≤ 100 ms p95, dry run ≤ 1.5 s, PDF ≤ 400 ms |
| 11.4 | IDOR across tenants: template, version, asset, card, cycle and override ids of another tenant | 404 / 403 |
| 11.5 | Public verify page `/verify/:code` | valid / replaced / withdrawn / not found / rate limited; shows only school, initials, class, term, status, issue date; no session header sent |
| 11.6 | Bell alerts with the Studio off or before the migration | no errors, no Studio notices |
| 11.7 | Old settings link `?view=old` | old page with a link back |

## Gap fixes (after Phase 11)

1. Cambridge / Normal year cards: bind the Cambridge preset (any or annual) to a class, open a Term 3 card: the card shows Terms 1-3 and the year block; a Term 1 card shows one term.
2. Manual decision: propose "Promoted" as class teacher, approve as reviewer: the decision block shows it on Normal, Cambridge and TVET (it overrides the TVET rule).
3. Publish different weights: the workbench numbers, rankings and school reports match the Studio card (ENGINE_V2 shadow or on).
4. Open the Studio as a REPORT_CARDS_APPROVE-only user: read-only from the start, no edit toast.
5. Studio top bar → Export PDF → This card / Whole class: progress toast "Preparing N cards… x/N", file downloads; a blocker refuses with an error toast and Retry.
6. Student or parent dashboard on a phone: the phone card shows; the "Printed card / Phone card" switch works; uploaded logo and signatures show.
7. Upload an SVG and a WebP logo: stored as PNG; the approval PDF shows them.
8. Cycle page and workbench: each class shows its template and version chip (Studio on).
9. Publish a draft that adds per-subject comments: the dialog says "Adds N entries across M classes"; after publishing, teachers get "<class>: N comments to write by <day>".
10. Daily digest after 07:00 for reviewers when a cycle is inside 48 h with items missing or a template was published.
11. Data-entry toasts appear bottom centre, flat, at most three.
12. Fill in on the card → Real card: amber boxes sit on the blocks that need input; saving refreshes the card.
13. /report-cards/my-comments: subjects across classes, one section per class.
14. Unpublish an approved card: /verify shows "withdrawn".
15. Brand kit phone Light / Dark switch changes the canvas phone view.
16. What's new on the templates page (dot until opened); GET /metrics counts publishes, PDFs, verifies and tour events.
