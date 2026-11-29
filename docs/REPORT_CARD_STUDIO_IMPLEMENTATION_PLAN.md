# Report Card Studio: implementation plan

**Product:** Amashuri · Task Mentor (`nga-task-mentor`), all tenants
**Date:** 2026-11-29 · **Status:** proposed, awaiting owner approval
**Inputs:**
- `REPORT_CARD_CUSTOMIZABLE_TEMPLATES_RESEARCH.md`: architecture, data model
- `REPORT_CARD_TEMPLATE_PROPOSALS.md`: the three editor proposals and the layering decision
- `REPORT_CARD_STUDIO_V2.md`: prototype behaviour, sections 1–11
- Prototype: `reports/report-card-template-prototype/`
  - `studio.html`, `engine.js`, `render.js`, `presets.js`
  - `verify.cjs`: 17 engine checks against printed cards

---

## Contents

1. [Summary](#1-summary)
2. [Goals, scope and success measures](#2-goals-scope-and-success-measures)
3. [What exists today and what we reuse](#3-what-exists-today-and-what-we-reuse)
4. [Target architecture](#4-target-architecture)
5. [Data model](#5-data-model)
6. [API contract](#6-api-contract)
7. [Validation rules](#7-validation-rules)
8. [UX system: layout, states, loading, notifications, motion](#8-ux-system)
9. [Info icons and the glossary](#9-info-icons-and-the-glossary)
10. [User guide for new users](#10-user-guide-for-new-users)
11. [Data entry and missing-data warnings](#11-data-entry-and-missing-data-warnings)
12. [Phases](#12-phases)
13. [Testing strategy](#13-testing-strategy)
14. [Security, privacy, multi-tenancy](#14-security-privacy-multi-tenancy)
15. [Performance budgets](#15-performance-budgets)
16. [Rollout and release](#16-rollout-and-release)
17. [Timeline and staffing](#17-timeline-and-staffing)
18. [Risk register](#18-risk-register)
19. [Definition of done](#19-definition-of-done)
20. [Decisions needed before Phase 1](#20-decisions-needed-before-phase-1)

---

## 1. Summary

**What we build.** The Report Card Studio replaces the two hard-coded report card builders (Normal, TVET) with **versioned, validated templates** per school. Each template has four parts:

| Part | What it says |
|---|---|
| **Structure** | What teachers collect |
| **Calculation** | A typed pipeline of operators |
| **Layout** | Blocks, a table, labels and a brand kit |
| **Binding** | Which programme, grade or class uses it |

**Who edits.** School admins edit templates in a guided, edit-on-the-card studio:
- 4 steps
- a live card
- a properties panel
- a templates manager
- preview and full screen
- a phone card
- a required QR verification code

**Rules that do not change.**
- An approved card keeps its frozen snapshot.
- Numbers never change silently: Phase 1 gates on **identical documents** before and after the engine refactor.

**Data entry.** The template also decides what teachers must enter (marks, comments, conduct, decision, custom fields). The plan includes easy entry (grid, paste, Excel import, fill-in on the card) and missing-data warnings with notifications (§11).

**Delivery.** Eleven phases, each releasable behind a feature flag. **Built with Claude Code** by role-based developer agents in 4 parallel stages: about **1–2 days of agent work**, then human review, migrations and QA (§17.1). The original human-team estimate of 17 weeks is kept in §17.2 for reference. The first school (NGA Cambridge Program) can be served at the end of **Phase 4**, through a developer-built preset, before the self-service studio ships.

---

## 2. Goals, scope and success measures

### 2.1 Goals
1. **Any school, its own card.** Calculation and design per school without code changes.
2. **WYSIWYG.** The screen card, PDF and phone card come from one template and look the same.
3. **Low effort, low stress.** Guided steps, smart defaults, one-click fixes, autosave, undo, and nothing goes live until publish.
4. **Trust.** Every number is explainable. Every card carries a QR code tied to its version. Approved cards are immutable.
5. **Complete data, no surprises.** Every item the card prints is easy to enter. Missing data is visible, notified and blocks approval.
6. **Consistent with Amashuri.**
   - Task Mentor tokens, blue-only UI, no shadows, rounded-full buttons.
   - A skeleton for every API wait; a toast for every outcome.
   - Light and dark themes (dark = black frame, `panel.dark`, `panel.raised`).
   - Desktop first, responsive down to phones.

### 2.2 In scope
| Area | Items |
|---|---|
| Templates | Engine, templates, versions, bindings, presets (Normal, TVET, Cambridge) |
| Studio | Shell; 4 guided steps; on-card editing (text, columns, blocks, lines, images); brand kit with school/card scopes |
| Calculation and columns | Calculation sentences; components and stored-mark mapping; columns |
| Viewing | Preview; full screen and class pack; phone card |
| Verification | QR verification (required) |
| Publishing | Templates manager, version history, restore, publish workflow, dry-run diff, notifications, audit |
| Help | Guided tour, help centre, glossary info icons |
| Card data | Per-subject comments (with AI drafts under the AI policy); manual decisions |
| Data entry | Template-driven requirements and custom fields; entry grid, "My comments", fill-in on the card, Excel round trip; completeness, approval gating, reminders |

### 2.3 Out of scope (later)
- An AI reading a photo of the old card (the keyword "smart start" ships now; AI setup comes after this plan).
- Free-form expression formulas for school admins. The escape hatch stays super-admin only and is not built in this plan.
- School-specific fonts beyond the vetted list. Arbitrary uploaded fonts are out.

### 2.4 Success measures (first term after launch)
| Measure | Target |
|---|---|
| Schools configured without developer help | ≥ 80% of new schools |
| Time for an admin to set up a card from a preset (first time, with the tour) | ≤ 30 min |
| Engine parity on existing cohorts at cut-over | 100% identical documents |
| Support tickets about wrong report card numbers | 0 caused by the engine |
| Studio interaction latency (edit → card updated) | ≤ 100 ms p95 on a mid laptop |
| Lighthouse accessibility (Studio page) | ≥ 95 |

---

## 3. What exists today and what we reuse

### 3.1 Server (`server/src`)

| Existing | Reuse as |
|---|---|
| `services/reportCardDocument.ts`: `buildCardDocuments`, `ReportCardDocument`, TVET maths | Becomes the engine adapter; maths moves to the operator registry |
| `services/reportCardGrader.service.ts`: `calculateSubjectGrade`, `combineAnnualSubjectGrades` | Wrapped by the operators `weighted_mean` and `mean_of_terms` |
| `services/reportCardBuilders.ts`: `builderStructure`, `effectiveCategory`, `gradingOf` | Replaced by preset definitions plus component `reads[]` |
| `services/tenantSettings.ts`: `report_card.scheme`, `grading.bands`, `branding` | Converted into template v1 (scheme) and the school brand (branding) |
| `services/componentWeights.ts`, `services/marksWeighting.ts` | Kept; called by the `weighted_mean` operator |
| `services/reportCardSnapshot.service.ts`, `reportCardWorkflow.ts`, `services/approvalLock.ts` | Kept; the snapshot gains `template_version_id` |
| `services/reportCardPdf*.ts` (pdfkit), `reportCardPdfCommon.ts` (QR via `qrcode`) | Split into per-block pdf renderers |
| `services/schoolProfile.ts` (MIS profile, 5-minute cache, `tk()` keys) | The source of school details for the header block |
| `utils/fileServer.ts` | Stores the brand assets (logos, signatures, stamp). Remember the "path before file" multipart trap |
| `tenancy/dbRouter.ts`, `tenancy/keys.ts` (`tk()`, `ctid()`) | Every new table lives in the tenant database; caches use `tk()` |
| Permissions: `REPORT_CARDS_VIEW_ALL / APPROVE / EDIT / COMMENT / REVIEW / PUBLISH / CREATE / VIEW_OWN / EXPORT_PDF` | Adds `REPORT_CARD_TEMPLATES_MANAGE`; `REPORT_CARDS_APPROVE` keeps today's access |
| `routes/reportCards.ts`: `GET /report-cards/structure`, templates and module endpoints, `PUT /scheme` | Stays for compatibility; new `/report-card-templates` router |

### 3.2 Client (`client/src`)

| Existing | Reuse as |
|---|---|
| `components/ui/`: `Skeleton`, `Tooltip`, `Modal`, `Drawer`, `ConfirmDialog`, `EmptyState`, `Tabs`, `Select`, `Button`, `Badge`, `UndoToast`, `PageHeader`, `FormField` | Building blocks of the Studio (no new UI kit) |
| `react-toastify` + `UndoToast` | Every action toast; undo in the toast |
| `framer-motion` | Panel, step, list and publish animations |
| `@dnd-kit/core` | Block and column reordering (keyboard accessible) |
| `react-hook-form` | Forms (school details, publish note, bindings) |
| `@reduxjs/toolkit` | The Studio store (draft, history, selection) |
| `components/ReportCard/templates/*` (`TemplateCanvas`, `InlineField`, `NormalTemplate`, `TvetTemplate`) | Replaced by the block renderer; `TemplateCanvas` scaling logic reused |
| Route `/report-cards/templates` (`ReportCardTemplatesPage`) | Becomes the Studio entry |
| Tailwind tokens `primary`, `panel.dark/raised/line`, `surface`, `border`, `text` | The only colour source for the Studio UI |

### 3.3 Known traps (from earlier work)
- **Client type-check.** `npx tsc --noEmit -p .` checks nothing. Use `-p tsconfig.app.json`.
- **Tests.**
  - `ReportCardBuilder.test` (5 tests) already fails on main. Rewrite it in Phase 6; don't treat its failures as regressions.
  - The custom `Select` needs `tests/helpers/select` `pickOption`.
- **Migrations.**
  - They run in **every tenant database**: hand-applied SQL plus a backup, as with the earlier report-card migrations.
  - Check the latest migration numbers in each repo before naming new ones.
- **MySQL 8.4 reserved words.** Backtick them (`System`, `Rank`, …).
- **Fixtures.** Never use real learner or staff names, IDs or phone numbers in fixtures; the prototype data is invented.

---

## 4. Target architecture

```
                     ┌──────────── Template (tenant DB) ─────────────┐
 MIS directory ──┐   │ versions[] → definition JSON (zod-validated)  │   bindings (programme/grade/class)
 marks/mappings ─┼──▶│ structure · calculation · layout · theme      │◀──────────────────────────────
 comments ───────┤   └────────────────────┬───────────────────────────┘
 decisions ──────┘                        │ resolveTemplate(card)
                                          ▼
                         engine.compute(def, cohort, view)  ── pure, shared package ──▶ ResultSet (+ explain)
                                          │
                     ┌────────────────────┼───────────────────────┬─────────────────────────┐
                     ▼                    ▼                       ▼                         ▼
             React blocks (Studio,   pdfkit blocks (PDF,      Phone card (student/     Snapshot on approval
             workbench, students)    class packs)             parent dashboards)       {document, template_version_id, sha256}
```

### 4.1 Packages

| Package | Contents | Used by |
|---|---|---|
| `shared/report-card-engine` (new TS package in the TM repo, imported by server and client) | Definition types + zod schema, operator registry, `compute`, `validate`, `resolveTheme`, `explain`, presets | Server (documents, preview, dry run), client (live Studio preview) |
| `server/src/services/reportCardTemplates/` | Repository, versioning, bindings, publish, dry run, asset handling, audit | Routes |
| `server/src/services/reportCardPdf/blocks/*` | One pdfkit renderer per block type | PDF and class pack |
| `client/src/features/reportCardStudio/` | Shell, steps, canvas, inspector, manager, guide, store, hooks, blocks | `/report-cards/templates` |
| `client/src/components/ReportCard/blocks/*` | One React renderer per block type (shared with the workbench and student views) | Studio, workbench, dashboards |

**The same engine runs on both sides.** The client previews instantly with no round trip. The server is authoritative: it recomputes on save, dry run, document build and snapshot. Parity tests guarantee both produce identical results.

### 4.2 Client state (Redux Toolkit slice `studio`)
```ts
interface StudioState {
  templateId: number | null;
  draft: TemplateDefinition | null;        // what the user edits
  base: { versionId: number; etag: string } | null;
  history: Patch[]; future: Patch[];        // undo / redo (immer patches, 100 deep)
  selection: { type: "block" | "column" | "line" | "cell" | "text"; id: string } | null;
  view: { card: "t1" | "t2" | "t3" | "year"; studentId: number; device: "print" | "phone"; mode: "edit" | "preview"; zoom: "fit" | number };
  scope: "school" | "card";                 // brand kit target
  save: { status: "idle" | "saving" | "saved" | "error" | "conflict"; at?: string };
  step: 1 | 2 | 3 | 4;
}
```

**Autosave.** Debounced 800 ms, as an optimistic `PATCH` with `If-Match: <etag>`. A `409 CONFLICT` opens a merge dialog (section 8.5).

### 4.3 Cohort data for the preview
`GET /report-card-templates/:id/sample` returns a **real class** of the school, anonymised client-side only on demand. It contains the cohort marks, subjects and MIS directory data the engine needs. It is cached per (class, term) in the store and reloaded only when the user picks another class.

---

## 5. Data model

All tables live in the **tenant database**. Ids are tenant-local; MIS ids repeat across tenants, so caches always go through `tk()`.

```sql
CREATE TABLE report_card_templates (
  id              INT AUTO_INCREMENT PRIMARY KEY,
  name            VARCHAR(120) NOT NULL,
  preset_of       VARCHAR(32)  NULL,              -- normal | tvet | cambridge
  status          ENUM('draft','active','archived') NOT NULL DEFAULT 'draft',
  current_version_id INT NULL,                    -- the live version
  draft_definition JSON NULL,                     -- autosaved working copy
  draft_etag      CHAR(32) NULL,
  draft_updated_by INT NULL, draft_updated_at DATETIME NULL,
  created_by INT NOT NULL, created_at DATETIME NOT NULL, updated_at DATETIME NOT NULL,
  deleted_at DATETIME NULL,
  UNIQUE KEY uq_rct_name (name, deleted_at)
);

CREATE TABLE report_card_template_versions (
  id              INT AUTO_INCREMENT PRIMARY KEY,
  template_id     INT NOT NULL,
  version         INT NOT NULL,
  definition      JSON NOT NULL,
  definition_sha256 CHAR(64) NOT NULL,
  engine_version  VARCHAR(16) NOT NULL,           -- engine that validated it
  note            VARCHAR(240) NULL,
  published_by INT NOT NULL, published_at DATETIME NOT NULL,
  UNIQUE KEY uq_rctv (template_id, version),
  FOREIGN KEY (template_id) REFERENCES report_card_templates(id)
);

CREATE TABLE report_card_template_bindings (
  id INT AUTO_INCREMENT PRIMARY KEY,
  template_id INT NOT NULL,
  scope ENUM('tenant','program','grade','class_group') NOT NULL,
  scope_id INT NULL,                              -- MIS id, NULL for tenant
  card_kind ENUM('termly','annual','any') NOT NULL DEFAULT 'any',
  UNIQUE KEY uq_binding (scope, scope_id, card_kind)   -- one card per scope
);

CREATE TABLE report_card_brand (                  -- school brand kit (one row)
  id TINYINT PRIMARY KEY DEFAULT 1,
  theme JSON NOT NULL,                            -- colours, fonts, lines, spacing (validated)
  updated_by INT NULL, updated_at DATETIME NULL
);

CREATE TABLE report_card_assets (                 -- logos, signatures, stamp
  id INT AUTO_INCREMENT PRIMARY KEY,
  kind ENUM('logo','accreditation_logo','signature','stamp') NOT NULL,
  role VARCHAR(32) NULL,                          -- signature role
  file_key VARCHAR(255) NOT NULL,                 -- file server key
  mime VARCHAR(40) NOT NULL, width INT, height INT, bytes INT,
  sha256 CHAR(64) NOT NULL,
  created_by INT NOT NULL, created_at DATETIME NOT NULL, deleted_at DATETIME NULL
);

CREATE TABLE report_card_subject_comments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  report_card_id INT NOT NULL, subject_id INT NOT NULL,
  comment TEXT NOT NULL,
  source ENUM('teacher','ai_draft') NOT NULL DEFAULT 'teacher',
  author_id INT NOT NULL, approved_by INT NULL, approved_at DATETIME NULL,
  updated_at DATETIME NOT NULL,
  UNIQUE KEY uq_rcsc (report_card_id, subject_id)
);

ALTER TABLE report_cards
  ADD COLUMN decision VARCHAR(64) NULL, ADD COLUMN decision_by INT NULL, ADD COLUMN decision_at DATETIME NULL;
ALTER TABLE report_card_snapshots
  ADD COLUMN template_version_id INT NULL, ADD COLUMN verification_code VARCHAR(48) NULL,
  ADD UNIQUE KEY uq_verification_code (verification_code);
-- categories become data, not an enum (values stay valid):
ALTER TABLE report_card_assessments    MODIFY category VARCHAR(16) NOT NULL;
ALTER TABLE subject_assessment_mappings MODIFY category VARCHAR(16) NOT NULL;
```

**How the data model works:**
- **Templates reference assets by id.** Images never sit inline in a definition. The prototype used data URLs; production uses `asset:<id>`, resolved to signed URLs.
- **Conversion migration.** Each tenant's `report_card.scheme` + `branding` becomes template "School card" v1, bound at tenant scope, plus the brand row. Old snapshots without `template_version_id` render through the legacy path, kept read-only.
- **Resolution order:** class group → grade → programme → tenant, then by `card_kind`.

---

## 6. API contract

**Router:** `/api/report-card-templates`. All JSON; zod-validated on the way in and out. Errors have the shape `{ code, message, details? }`.

| Method & path | Permission | Purpose | Notable errors |
|---|---|---|---|
| `GET /` | `REPORT_CARDS_APPROVE` or `REPORT_CARD_TEMPLATES_MANAGE` | List templates: status, version, bindings, updated, thumbnail data | – |
| `POST /` | MANAGE | Create from a preset or by duplicating `{ from: "preset:cambridge" \| "template:12", name }` | `NAME_TAKEN` |
| `GET /:id` | APPROVE / MANAGE | Template + draft + live version + etag | `NOT_FOUND` |
| `PATCH /:id/draft` | MANAGE | Autosave the draft (`If-Match`). Body: full definition or JSON Patch | `412/409 CONFLICT`, `INVALID_DEFINITION` (with paths) |
| `POST /:id/validate` | APPROVE / MANAGE | Server validation + suggestions for a definition | – |
| `POST /:id/dry-run` | APPROVE / MANAGE | Run draft vs live on a real class: per learner totals, moved averages, missing marks | `NO_CLASS_DATA` |
| `POST /:id/publish` | MANAGE | Publish the draft as version n+1 `{ note }` | `BLOCKERS` (validation list), `CONFLICT` |
| `GET /:id/versions` | APPROVE / MANAGE | Version history | – |
| `POST /:id/versions/:v/restore` | MANAGE | Copy a version into the draft (never overwrites live) | – |
| `PUT /:id/bindings` | MANAGE | Replace bindings `[{scope, scope_id, card_kind}]` (moves a programme from its old template, in a transaction) | `SCOPE_UNKNOWN` |
| `POST /:id/archive` · `/:id/unarchive` | MANAGE | Archive keeps versions; bindings removed | `IN_USE_BY_OPEN_CYCLE` |
| `GET /:id/sample?class_group_id&term` | APPROVE / MANAGE | Cohort data for the live preview | `NO_CLASS_DATA` |
| `GET /brand` · `PATCH /brand` | read: any staff · write: MANAGE | The school brand kit (`If-Match`) | `INVALID_THEME` |
| `POST /assets` (multipart: `kind`, `role?`, then `file`) | MANAGE | Upload a logo, signature or stamp (server resize, sanitise, hash) | `UNSUPPORTED_TYPE`, `TOO_LARGE`, `UNSAFE_SVG` |
| `GET /assets/:id` | any signed-in user of the tenant | Signed, cached image | – |
| `DELETE /assets/:id` | MANAGE | Soft delete (refused while referenced by a live version) | `ASSET_IN_USE` |
| `GET /resolve?student_id&term&year` | staff / owner | Which template + version a card uses | – |
| `GET /presets` | APPROVE / MANAGE | Built-in presets (from the engine package) | – |
| `GET /verify/:code` (public, rate limited) | none | Verification page data: school, learner initials, class, term, status `valid \| replaced \| withdrawn`, issued date | `404` |

**Behaviour shared by these endpoints:**
- **Audit log.** Every write records actor, template, version and a diff summary in the existing audit log.
- **Rate limits.** Uploads: 20 per user per hour. Dry run: 30 per user per hour. Verify: 60 per IP per minute.

---

## 7. Validation rules

One zod schema (`TemplateDefinitionSchema`) lives in the engine package and is used by both client and server.

**On the client:**
- Errors show inline under the control, as a chip in the canvas bar and as an item in the checklist.
- The server repeats the validation and is the authority.

| # | Rule | Severity | Where shown | One-click fix |
|---|---|---|---|---|
| V1 | `weighted_mean` component weights sum to 100 | blocker | sliders, checklist | Balance to 100 |
| V2 | At least one component; codes unique, `^[A-Z][A-Z0-9]{0,7}$` | blocker | components table | – |
| V3 | Every component `reads[]` ⊂ known stored categories | blocker | components table | – |
| V4 | Grade bands cover 0–100 with no gaps or overlaps; letters unique | blocker | grades step | Sort and fill gaps |
| V5 | Competence thresholds 0–100 for every subject group | blocker | grades step | – |
| V6 | Layout references only existing metrics and components | blocker | columns | Remove column |
| V7 | Position shown ⇒ ranking on | blocker | inspector | Turn ranking on |
| V8 | A visible QR verification block exists (exactly one) | blocker | block list | Add it (automatic) |
| V9 | Exactly one results table, one header, one title | blocker | block list | – |
| V10 | Weighted terms: at least one weight > 0 | blocker | year step | – |
| V11 | Decision options: 2–5 unique, ≤ 32 characters each, when decision mode ≠ none | blocker | decision step | – |
| V12 | Text contrast ≥ 4.5:1 on white; headings ≥ 3:1; table heading vs text ≥ 4.5:1 | warning | suggestions | Use dark text / darken / reset |
| V13 | More than 15 columns on a portrait page | warning | suggestions | Landscape / totals only |
| V14 | Labels ≤ 40 characters; titles ≤ 80; no control characters; no HTML | blocker (server strips) | inline | – |
| V15 | Theme values in range (sizes, margins, line widths, radius); fonts from the allow list; colours `#RRGGBB` | blocker | brand kit | Reset field |
| V16 | Assets: PNG / JPEG / WebP / SVG; ≤ 2 MB upload; resized to ≤ 1600 px; SVG sanitised (no script, no external refs) | blocker | upload | – |
| V17 | Bindings: a scope used by one template at a time; archived templates cannot be bound | blocker | publish step | Move it here |
| V18 | Publishing needs: no blockers, at least one binding, a note ≤ 240 characters (optional) | blocker | publish dialog | – |
| V19 | Optimistic concurrency: draft etag must match | blocker | conflict dialog | Merge / reload |
| V20 | Template name 3–120 characters, unique among non-deleted | blocker | name field | – |

---

## 8. UX system

### 8.1 Layout shell (desktop first)

```
┌ Top bar (42 px): Design|Templates · template name + status · steps ①②③④ · theme · undo/redo · ⌘K · Publish ┐
├ Guide (clamp 280–360 px) ┬ Canvas (fluid) ──────────────────────────────────┬ Properties (clamp 272–340) ┤
│ step header              │ bar: Term·Year · learner ‹ › · ⚠ Problems N     │ context panel              │
│ ── scrolls ──            │ ── scrolls: the card ──                         │ ── scrolls ──              │
│ Back · Next              │      floating view bar: Edit|Preview · Print|Phone · − Fit % + · ⛶            │
└──────────────────────────┴──────────────────────────────────────────────────┴────────────────────────────┘
```

- **One screen.** The page never scrolls; each pane body scrolls (`overscroll-behavior: contain`).
- **Breakpoints.**
  - ≥ 1241 px: three panes.
  - 861–1240 px: properties becomes a drawer, with a badge for open suggestions.
  - ≤ 860 px: the guide becomes a drawer, a guide bar is pinned under the canvas, and a ⋯ menu holds the rest.
- **Container queries** shorten labels by canvas width, not window width.
- **Target matrix** (from the prototype measurements):

| Screen | Top bar | Canvas bar | Fit |
|---|---|---|---|
| 1280×720 | 1 row | 1 row | ~56% |
| 1366×768 | 1 row | 1 row | ~63% |
| 1440×900 | 1 row | 1 row | ~68% |
| 1536×864 | 1 row | 1 row | ~73% |
| 1680×1050 | 1 row | 1 row | ~81% |
| 1920×1080 | 1 row | 1 row | 100% |
| 2560×1440 | 1 row | 1 row | 130% (cap) |
| 1024×768 | 1 row | 1 row | properties drawer |
| 390×844 | 2 rows | 1 row (swipe) | – |

### 8.2 Design tokens (Studio UI)
- **Colours** come only from `client/tailwind.config.js`:
  - `primary` `#2563eb` (hover `#1d4ed8`, soft `#eff6ff`)
  - `surface` `#f8fafc`
  - `border` `#e2e8f0`
  - `text` `#1e293b` / `#64748b`
- **Dark theme:** black frame, `panel.dark` `#0b0d12`, `panel.raised` `#12151c`, `panel.line` `rgba(255,255,255,.07)`, primary blue-500 for buttons and blue-400 for text.
- **Status colours** (green, amber, red) only for status. No violet, indigo or sky; no shadows; no accent strips; buttons `rounded-full`.
- **The card** always renders as light paper (`color-scheme: light`), whatever the app theme. **Its** colours are the school's (owner decision, 2026-11-29).

### 8.3 Loading states: every API call has one

| Call | While waiting | On success | On failure |
|---|---|---|---|
| Templates list | 4 skeleton template cards (thumbnail block + 3 lines + 2 pills) | cards fade and rise in, 40 ms stagger | EmptyState with Retry + error toast |
| Open template (`GET /:id` + `/sample`) | **Shell skeleton**: guide skeleton (step header, 3 tiles, 4 rows), card skeleton on paper (header bar, title, 2×2 identity lines, 12-row table), properties skeleton (2 groups) | content cross-fades (160 ms) | Inline error card in the canvas: "We couldn't load this class" + Retry + Choose another class |
| Switch class or term (`/sample`) | Card keeps showing, dimmed to 60%, with a thin indeterminate progress bar in the canvas bar | new card fades in | Toast; card returns to the previous class |
| Autosave (`PATCH draft`) | Top bar status "Saving…" with a spinner dot | "Saved · just now" (relative time) | "Not saved, retrying" (amber) with backoff 2 / 5 / 15 s, then "Offline: changes kept on this device" + Retry |
| Validate (server) | The checklist items show small spinners | ticks animate in | Toast; client results stay |
| Dry run | The "What changes for families" panel shows a skeleton of 3 rows + a meter | numbers count up (300 ms) | Inline error + Retry |
| Publish | Dialog button shows a spinner and "Publishing…"; the dialog stays open | check-mark animation, toast "Published v4", status pill flips to Live | Dialog shows the blocker list or the error; nothing changes |
| Upload asset | Thumbnail slot shows a progress ring (upload %) then "Processing…" | image fades in; toast | Slot shows the error under it ("SVG contains scripts", "Over 2 MB") |
| Versions list | 5 skeleton rows | – | Retry |
| Restore version | Row button spinner | toast "Restored v2 as a draft change" + Undo | toast |
| Bindings update | Chip spinner on the clicked programme | toast "Primary now uses this card" | chip reverts + toast |
| Full screen class pack | Page skeletons for not-yet-rendered learners (virtualised) | cards render as they scroll in | – |
| PDF export | Button spinner; for class packs a progress toast "Preparing 32 cards… 12/32" | download starts + toast | toast with Retry |

**Rules:**
- **No layout shift.** Skeletons mirror the real layout.
- **No skeleton flash** for responses under 150 ms: delay showing it by 150 ms, then keep it at least 300 ms.
- `aria-busy` on the busy region, with a polite live-region announcement.

### 8.4 Notifications

| Event | Toast (react-toastify) | In-app (NotificationBell) | Email / Reminder Hub |
|---|---|---|---|
| Any edit | short label + **Undo** (UndoToast), 2.6 s | – | – |
| Autosave failed repeatedly | sticky warning with Retry | – | – |
| Conflict (someone else saved) | sticky with "Review changes" | – | – |
| Template published | success "Published v4. New drafts use it." | to approvers and DoS of bound programmes: "Cambridge Primary v4 is live" | optional digest |
| Template restored / archived | success + Undo (archive) | to MANAGE holders | – |
| Asset replaced (logo or signature) | success | to MANAGE holders ("Logo changed by …") | – |
| Binding moved (programme now uses another card) | success | to class teachers of that programme | – |
| Validation blocker on publish | error listing the first blocker + "Show all" | – | – |
| Draft untouched for 14 days with unpublished edits | – | to the last editor: "Edits to Cambridge Primary aren't live" | Reminder Hub item |

**Toast style:**
- **Copy:** active voice, names the result ("Published v4"), never apologises.
- **Placement:** bottom centre, above the floating view bar (78 px).
- **At most 3 visible.**

### 8.5 Error and conflict handling
- **409 CONFLICT on autosave.**
  - The dialog shows "Changed by Aline 2 min ago" with a side-by-side summary of the changed areas.
  - Choices: **Keep mine** (rebase onto the latest and resubmit), **Use theirs** (reload), **Copy mine to a new draft**.
- **Offline.**
  - The draft keeps saving to IndexedDB, and a banner says "Offline: your changes are kept on this device".
  - On reconnect it syncs with the etag check.
- **Permission lost mid-session (403).** The Studio switches to read-only, with a banner and a link to ask an admin.

### 8.6 Interactions (from the prototype, kept)
- **Edit on the card.**
  - Text: click to edit; Enter saves; Esc cancels.
  - Columns: click a heading.
  - Blocks: hover toolbar with move, hide, settings and drag; **+** inserts; double-click opens; ⌥↑ / ⌥↓ move; Delete hides.
  - Lines: hover highlights the line with a label; click edits it; a hidden line leaves a dashed placeholder while editing.
  - Images: click the logo or a signature to replace it.
- **Explain any number.** A bubble shows its derivation.
- **Problems overlay.** Highlights results not assessed yet and drafted comments.
- **Command menu.** ⌘K searches every action.
- **Keyboard map.** Shown under `?`: F full screen, V preview, [ ] learner, ⌘Z / ⇧⌘Z.
- **Required blocks** (results table, QR verification) cannot be hidden or removed.

### 8.7 Motion (framer-motion, purposeful and quick)

| Element | Motion | Duration / easing |
|---|---|---|
| Pane drawers (≤ 1240 px) | slide + fade | 200 ms, `easeOut` |
| Step change | content slides 12 px in the direction of travel + fade | 180 ms |
| Block reorder | `layout` animation (FLIP) | 220 ms spring (stiffness 500, damping 40) |
| Column move | header + cells slide | 180 ms |
| Toast | rise 8 px + fade | 200 ms |
| Selection outline | fades in | 120 ms |
| Suggestion applied | item collapses, counter ticks down | 200 ms |
| Publish success | check mark draws (SVG path), pill colour cross-fade | 400 ms |
| Skeleton | existing shimmer (`animate-shimmer`) | – |
| Number changes in dry run | count up | 300 ms |

**Rules:**
- Respect `prefers-reduced-motion`: replace movement with instant changes and keep fades ≤ 100 ms.
- Never animate the card's numbers while editing. The card must feel instant.

### 8.8 Accessibility
- **Keyboard.** Every control works with the keyboard. Drag and drop has keyboard alternatives (dnd-kit sensors + ⌥↑ / ⌥↓).
- **Focus.** Visible focus everywhere. Focus is trapped in dialogs and full screen. Esc closes the top layer.
- **Screen readers.**
  - The card canvas has `role="document"`; selection announcements go through a polite live region ("Column Grade selected").
  - The colour pickers have text inputs too.
  - Toggles are real checkboxes with labels.
- **Contrast.** Studio UI ≥ 4.5:1 in both themes. The card's contrast is guarded by V12.

---

## 9. Info icons and the glossary

**Component:** `<InfoTip term="sum_of_terms" />`.
- A small `ⓘ` (16 px, `text-muted`), built on the existing `Tooltip`.
- **Hover or focus** shows a 1–2 sentence explanation and a "Learn more" link that opens the matching help article in the guide panel.
- **On touch**, it opens on tap.
- **Content** lives in one glossary file (`studioGlossary.ts`), so wording stays consistent and can be translated.

| Term (key) | Where the ⓘ appears | Text (short) |
|---|---|---|
| `weighted_parts` | step 2, term mark | Each part counts by its weight; parts without marks are left out, and the rest are rescaled. |
| `module_weight` | step 2 (TVET) | Each part is marked out of the module's weight (learning hours × 10); they count equally. |
| `sum_of_terms` | step 2, year | The terms are added up: 79 + 73 + 88 = 240 / 300. Terms a learner wasn't enrolled in are left out. |
| `mean_of_terms` | step 2, year | The year is the average of the term percentages. |
| `weighted_terms` | step 2, year | Later terms can count more, e.g. 30 / 30 / 40. |
| `pass_mark` / `pass_line` | step 2, grades | The lowest % that counts as a pass (letters) or as Competent (TVET), per module group. |
| `competence` | grades, key | C = Competent, NYC = Not Yet Competent. |
| `class_average` | columns | The mean % of the learners assessed in that subject; on the year card, the mean of their annual %. |
| `position` | columns | Rank on the overall average; equal averages share a place (1, 1, 3). |
| `overall_average` | step 2 | Every subject the same, or bigger modules count more. |
| `not_enrolled` | results table | The learner joined later; that term is shown as "Not enrolled" and left out of the year. |
| `totals_only` | results table | On the year card each term shows only its total and grade; term cards keep the parts. |
| `reads` | components | Which stored marks a part uses. Existing mappings are never rewritten. |
| `brand_scope` | brand kit | Whole school changes every card; This card only overrides one template. |
| `draft_live` | status pill | Draft edits are not live; families see the live version until you publish. |
| `version` | publish, QR | Each publish makes a new version. Approved cards keep the version they were approved with. |
| `snapshot` | publish dialog | An approved card is frozen exactly as approved, including its numbers and design. |
| `qr_verification` | QR block | Scanning opens the school's page for this exact card; a reopened card's old code says "replaced". |
| `problems` | canvas bar | Results not assessed yet and comments still drafted by AI. |
| `dry_run` | publish step | We compute this class with the new and the live version and show what would change. Nothing is saved. |
| `deliberation` | TVET block | How modules are judged and the pass lines used. |
| `provisional` | watermark | Shown on unapproved cards. |

---

## 10. User guide for new users

**Component family:** `features/reportCardStudio/guide/`.

### 10.1 First-run welcome (`<StudioWelcome>`)
- A modal on the first visit (per user, stored server-side in `user_preferences.studio_onboarded`).
- Title: "Make your school's report card".
- Three choices:
  1. **Take the 2-minute tour** (recommended)
  2. **Start from a ready card** (jumps to step 1)
  3. **I know my way: skip**
- Shows a 6-second looping, muted preview of on-card editing.
- Can be reopened from **? Help → Take the tour again**.

### 10.2 Guided tour (`<StudioTour>`)
**How it looks.** A spotlight coach-mark tour: the target is highlighted with a cut-out over a dimmed backdrop, and a card next to it shows the step, "Back / Next / Skip tour" and "3 of 9".

**The 9 stops:**
1. Steps (top bar)
2. Starting cards (guide)
3. The live card ("Click anything to change it")
4. Hover a block toolbar
5. Click a number (explanation)
6. Properties and suggestions
7. Brand and lines
8. Preview and full screen
9. Publish and checklist

**Behaviour:**
- **Interactive stops** wait for the action ("Try it: click the title"), with a "Do it for me" fallback.
- **Resilient:** a missing target, such as a collapsed drawer on small screens, is opened automatically or the stop is skipped.
- **Resumable:** the position is saved, and analytics events record the furthest stop reached.
- **Built with** framer-motion and the existing `Tooltip` positioning logic; no new dependency.
- **Accessible:** focus moves to the tour card, Esc ends the tour, and it works with reduced motion.

### 10.3 Help panel (`<StudioHelp>`, key `?`)
- A right-side drawer with a search box and articles grouped by step:
  - Getting started
  - Marks and calculations
  - Design and brand
  - Lines and borders
  - QR verification
  - Publishing and versions
  - Troubleshooting ("My numbers changed", "The table is too small", "I can't hide a block")
- **Article format:** Markdown in the repo (`docs/studio-help/*.md`), with embedded short clips, produced with the existing Kokoro + puppeteer guide-video pipeline.
- **Linked:** every info icon's "Learn more" opens its article.

### 10.4 Contextual guidance (always on)
- **Step headers** say what and why in one line.
- **Next is always visible**, with a suggested action ("Next: Marks →").
- **Empty states** have a primary action ("No templates yet → Start from a ready card").
- **Checklist** on step 4, with a progress meter and one-click fixes.
- **Badge counts** on the properties button when the panel is hidden.

---

## 11. Data entry and missing-data warnings

A template does more than draw a card. It also decides **what has to be entered** before the card can be approved. The Studio and the workbench derive that list from the published template:
- teachers are never asked for something the card does not print;
- everything the card prints is either computed, synced, or asked for in one obvious place.

### 11.1 Data requirements come from the template
`engine.requirements(definition, cardKind)` returns the requirement list for a card. The workbench, the completeness checks and the notifications all read this one list.

| Requirement | When it applies | Level | Entered by | Source / where | Validation |
|---|---|---|---|---|---|
| Marks per component (CW, HW, MD, EOT / FA, CA, IA / custom) | always | learner × subject × component | subject teacher | existing marks entry + mapping (assessments mapped to the component's `reads[]`) | existing rules: absent = 0, exempt excluded; range 0–max |
| Conduct / behaviour mark | `conduct` summary row shown | learner × term | class teacher | workbench grid | number 0–max (40 on TVET); step 0.5 |
| Comment per subject | `comment` column shown | learner × subject | subject teacher (AI draft allowed under the AI policy) | grid, "My comments", fill-in on the card | 10–220 characters (template `max_chars`); no unresolved `{{…}}`; not identical to another learner's comment in the same subject (warning) |
| Term comment (trainer) | `term_comment` row | learner × term | class teacher | grid | 10–200 characters |
| Class teacher / head comments | comments block | learner | class teacher / head | grid, fill-in | 10–300 characters |
| Decision | decision block, mode = manual, annual card | learner | class teacher proposes, reviewer approves | grid, fill-in | one of the template options |
| Attendance | attendance block | learner × term | **synced** from Tendo (`/integration/attendance/class/:id/term`) | read-only, with "refresh" | present + absent ≤ school days |
| Attributes / learner profile | attributes block | learner × attribute | class teacher | grid (rating select) | one of the rating scale values |
| Next term begins | next-term block | school × term | admin | cycle settings | a date after the term end |
| Signatures, stamp, logos | signature / header blocks | school | admin | brand kit (Studio) | asset rules V16 |
| Qualification, trade, RQF, sector, district, head teacher | TVET header / qualification | school / grade | admin | MIS school profile, grade RQF level | non-empty when shown |
| Module weights | TVET `sum_scaled` | subject | admin | MIS `Subject.module_weight` (TM override) | 1–1000 |
| Registration / SDMS number | identity block field | learner | admin | MIS | non-empty when shown |
| Preferred name (comment tokens) | a comment uses `{{student.preferred_name}}` | learner | admin / class teacher | MIS profile (falls back to first name, with a warning) | 1–40 characters |
| **Custom fields** (school-defined, e.g. "Clubs", "Leadership role", "Days of internship") | a custom-field block shows them | learner or class × term / year | role chosen in the template | grid column | type rules: text (max), number (min/max/step), select (options), date (range), yes/no |

**Custom fields in the definition:**
```ts
structure.fields: Array<{
  key: string;                // ^[a-z][a-z0-9_]{1,30}$
  label: string;              // ≤ 40 chars, printed on the card
  type: "text" | "number" | "select" | "date" | "boolean";
  level: "learner" | "class"; period: "term" | "year";
  required: boolean;
  enteredBy: "class_teacher" | "subject_teacher" | "admin";
  max?: number; min?: number; step?: number; options?: string[]; maxChars?: number;
  help?: string;              // shown as the field's info icon
}>
```
A new block, `custom_fields`, prints them (list or two-column layout). Its values are stored in `report_card_inputs`.

### 11.2 Easy entry
1. **"Data to complete" grid**: a workbench tab per class, built from the requirements.
   - **Layout.** Rows are learners; columns are requirements, grouped (Comments · Conduct · Decision · Custom). Frozen first column (learner) and header. Each column header has an info icon with the requirement's help and who enters it.
   - **Entry.**
     - Spreadsheet keyboard: arrows, Tab, Enter, Esc, F2 to edit.
     - Type to replace; **paste from Excel / Sheets** (TSV) into a range, with a preview of what will change.
     - **Fill down** (⌘D); **apply to all** (dates, the same decision).
   - **Saving.** Inline validation as you type; each cell autosaves (debounced 600 ms) with a per-cell state: saving dot → saved tick → error with the message.
   - **Recovery.** Row-level undo, and the toast Undo for bulk actions.
   - **Comments.**
     - A wide editor drawer with a character counter and a live preview of the tokens ("Amani shows…").
     - Optional **AI draft** for the selected or empty cells, with approve all / edit / discard, under the AI policy. AI text stays marked "drafted" until approved.
   - **Filters.** Missing only · my columns only · learner search.
2. **"My comments"** for subject teachers: one list per subject across their classes, with a progress ring and next-missing navigation (J / K).
3. **Fill-in on the card.**
   - In the workbench preview, every missing required item shows as an amber dashed box ("Add comment", "Add conduct mark").
   - Clicking it opens the small editor right there (same validation and autosave).
   - Saving moves to the next missing item on that card ("Next missing →").
4. **Phone-friendly entry.** On ≤ 860 px the grid becomes one learner card at a time, with swipe or next and large inputs. For teachers entering conduct and comments on a phone.
5. **Excel round trip.**
   - "Download template" builds an .xlsx with exactly the class's requirement columns and validation lists.
   - Upload shows a **dry run** (rows matched by registration number, then name; changes; errors per cell), then a commit. The pattern is reused from the MIS academics bulk upload.
6. **Marks entry stays where it is.** Absent / exempt, paste, drafts, mapping strip, "Map N" suggestions. The requirement list links to it ("12 marks missing in Mathematics → open Grades").

### 11.3 Missing-data warnings and notifications
- **Completeness everywhere.**

| Place | What it shows |
|---|---|
| Learner card | Ring "9 of 11 complete" |
| Class row (cycle page) | Progress bar + "12 missing" chip, coloured by severity |
| Cycle header | Overall % and the next deadline |
| Studio publish dialog | Impact on data entry: "Turning on comments per subject adds 117 entries across 3 classes" |

- **Severity.**
  - **Required + missing** = amber, turning red within 48 h of the cycle deadline.
  - **Optional + missing** = grey.
  - **Synced data stale** (attendance not refreshed this term) = info.
- **Warnings in context.**
  - The workbench banner lists what blocks submission: "Grade 1 A can't be submitted: 5 comments and 2 conduct marks missing". Each item is a link that filters the grid.
  - The card preview **Problems** overlay (from the Studio) is extended with the amber "Add" boxes.
- **Approval gating.**
  - "Submit for review" and "Approve" are refused (HTTP 422 `MISSING_REQUIRED_DATA` with the list) while required items are missing.
  - An approver may override **one item at a time** with a reason (logged in the audit and printed as "–" on the card).
  - Optional items never block.
- **Notifications.**

| Trigger | Who | Channel |
|---|---|---|
| Cycle opens (or template publish adds requirements) | each responsible person, for their own items | bell: "Grade 1 A: 18 comments to write by Fri 12 Dec" |
| 3 days and 1 day before the deadline, still missing | the responsible person | bell + Reminder Hub item (new MIS kind `report_card_data_missing`, with deep link) |
| 48 h before the deadline, still missing | class teacher + DoS (escalation summary) | bell + daily digest |
| All required data complete for a class | class teacher | bell: "Grade 1 A is ready to submit" + toast if online |
| Import finished | the uploader | toast + bell (rows changed / failed) |

  - Notifications are grouped (one per class per person per day), respect quiet hours, and have one-click deep links to the filtered grid.
- **MIS Home.** A "Report card data" attention card, next to the existing marks attention, with counts per class for the signed-in teacher.

### 11.4 API and data additions
```sql
CREATE TABLE report_card_inputs (            -- conduct, term comments, decision proposal, custom fields
  id INT AUTO_INCREMENT PRIMARY KEY,
  report_card_id INT NOT NULL,
  input_key VARCHAR(48) NOT NULL,            -- e.g. conduct:t2, term_comment:t3, field:clubs
  subject_id INT NULL,
  value JSON NOT NULL,
  source ENUM('teacher','ai_draft','import','sync') NOT NULL DEFAULT 'teacher',
  entered_by INT NOT NULL, approved_by INT NULL, updated_at DATETIME NOT NULL,
  UNIQUE KEY uq_rci (report_card_id, input_key, subject_id)
);
CREATE TABLE report_card_input_overrides (   -- approver waivers for missing required items
  id INT AUTO_INCREMENT PRIMARY KEY, report_card_id INT NOT NULL, requirement_key VARCHAR(64) NOT NULL,
  reason VARCHAR(240) NOT NULL, created_by INT NOT NULL, created_at DATETIME NOT NULL
);
```
**Existing columns stay authoritative** and are mapped through the requirement keys: `report_cards.behaviour_mark`, `class_teacher_comment`, `head_teacher_comment`, `report_card_attributes`.

| Method & path | Permission | Purpose |
|---|---|---|
| `GET /report-cycles/:id/requirements?class_group_id` | staff of the class | The requirement matrix: learners × requirements, with values, state and who enters |
| `PATCH /report-cards/:id/inputs` | the requirement's role (or approver) | Batch cell updates `{ key, subject_id?, value }[]`; per-card etag; 422 with per-cell errors |
| `POST /report-cycles/:id/inputs/import` (`?dry_run=1`) | class teacher / admin | Excel import: dry run then commit |
| `GET /report-cycles/:id/inputs/export?class_group_id` | staff | The .xlsx template with validation lists |
| `GET /report-cycles/:id/completeness` | staff | Counts per class / learner / person and the deadline status |
| `POST /report-cards/:id/inputs/ai-draft` | subject / class teacher (AI policy) | AI drafts for chosen empty comment cells |
| `POST /report-cards/:id/overrides` | `REPORT_CARDS_REVIEW` / `APPROVE` | Waive one missing required item, with a reason |

**Validation rules added:**

| # | Rule | Severity |
|---|---|---|
| V21 | Custom field keys unique, valid pattern; labels ≤ 40 characters; select fields have 2–20 options | blocker (template) |
| V22 | An entered value matches its requirement type and range (number / step / date / options / length) | blocker (cell) |
| V23 | Required items complete before submit / approve, unless waived with a reason | blocker (workflow) |
| V24 | Duplicate comment text across learners in one subject | warning |
| V25 | Attendance synced this term before approval | warning |

### 11.5 Loading and feedback for data entry
| Call | Waiting | Success | Failure |
|---|---|---|---|
| Requirement matrix | grid skeleton: frozen column with 10 name bars + 6 header pills + cell blocks | fades in | inline error + Retry |
| Cell save | saving dot in the cell | tick for 1 s | red outline + message; value kept; Retry on the cell |
| Paste / fill down (bulk) | a progress bar in the grid toolbar; cells show saving dots | toast "Saved 24 cells" + Undo | toast with "Show 3 errors" (filters to them) |
| AI drafts | the chosen cells show shimmer text | drafts appear marked "drafted" | toast with the reason (AI off / quota) |
| Import dry run | modal skeleton of the change table | change table with counts | per-row errors listed |
| Completeness | ring and bar skeletons | values count up | hidden + small retry icon |


---

## 12. Phases

Each phase ends with a working, tested increment behind the feature flag `studio.enabled` (per tenant). **Estimates** are calendar weeks for 2 full-stack engineers (E1, E2), with a part-time designer (D) and QA.

### Phase 0: Decisions and groundwork (week 1)
**Goal:** unblock the build and remove ambiguity.

- [ ] Owner answers §20 (decision questions) and signs off the phase plan.
- [ ] ADRs (architecture decision records):
  - [ ] shared engine package
  - [ ] pdfkit block renderers
  - [ ] asset store on the file server
  - [ ] etag concurrency
  - [ ] feature-flag strategy
- [ ] D: hi-fi Figma frames from the prototype:
  - [ ] shell, 4 steps, inspector variants, manager
  - [ ] skeletons, dialogs, tour
  - [ ] light and dark, desktop and 1024 / 390
- [ ] Collect anonymised golden cohorts (marks only, invented names) from both tenants: Normal, TVET (Term 1–3), Cambridge annual.
- [ ] Create `docs/report-card-studio/` with this plan, the ADRs and the glossary draft.

**Exit:** decisions recorded; designs approved; golden cohorts committed.

### Phase 1: Engine extraction and parity (weeks 2–3)
**Goal:** the new engine produces **identical** documents to today's builders. No UI change.

- [ ] Create `shared/report-card-engine` (TS, ESM + CJS build, zero runtime deps except zod).
- [ ] Port the prototype engine to TS:
  - [ ] Operators: `weighted_mean`, `sum_scaled`, `sum_of_terms`, `mean_of_terms`, `weighted_terms`, `band`, `competence`, `class_mean`, `rank`, `decision_rule`.
  - [ ] Every operator has `explain()`.
  - [ ] Component weights (`componentWeights.ts`) are applied inside `weighted_mean`.
- [ ] Presets: express Normal and TVET as definitions. Add Cambridge.
- [ ] Adapter: `buildCardDocuments` calls `engine.compute` and maps the ResultSet → `ReportCardDocument` (same `DOCUMENT_SCHEMA`), behind `ENGINE_V2=shadow|on`.
- [ ] **Shadow mode:** compute both and log any difference (tenant, card, field). Never serve v2 in shadow.
- [ ] Tests:
  - [ ] engine unit tests: the 17 prototype checks + edge cases (absent, exempt, not enrolled, partial weights, ties)
  - [ ] **golden parity** on the cohorts: 100% identical documents

**Exit:** parity 100% on golden cohorts; 1 week of shadow mode in production with zero diffs → `ENGINE_V2=on`.

### Phase 2: Data model and migrations (week 4)
**Goal:** templates exist as data; today's settings convert into them.

- [ ] Migrations (Sequelize + hand-applied SQL per tenant, with a backup first):
  - [ ] the tables in §5
  - [ ] enum → VARCHAR
  - [ ] the snapshot columns
- [ ] Conversion script, idempotent: `scheme` + `branding` → template v1 + brand row + tenant binding. Dry run first with a printed diff.
- [ ] Models + repositories; tenant-scoped caches via `tk()`.
- [ ] `resolveTemplate(card)` (binding order) + tests.
- [ ] Snapshots record `template_version_id` and `verification_code` on approval.

**Exit:**
- Migrations applied to the test DB and both production tenant DBs (with backups).
- Every tenant has a v1 template.
- Existing cards render identically through `resolveTemplate`.

### Phase 3: Template API, validation, permissions, audit (weeks 5–6)
**Goal:** a complete, secure backend for the Studio.

- [ ] Router `/api/report-card-templates` (§6), with zod schemas shared from the engine package.
- [ ] Validation V1–V20 server-side; suggestion engine (warnings + fix descriptors).
- [ ] Draft autosave with etag; publish (transactional: version row, live pointer, bindings check); restore; archive.
- [ ] Dry run: draft vs live on a real class: moved averages, missing marks, column overflow hints.
- [ ] Assets:
  - [ ] Upload via `utils/fileServer.ts` (multipart field order: `path` before `file`).
  - [ ] Server-side resize (sharp), sha256 dedupe.
  - [ ] SVG sanitiser (DOMPurify + jsdom; reject `<script>`, `on*`, external `href`).
  - [ ] Signed GET.
- [ ] Public `/verify/:code` endpoint + rate limit.
- [ ] Permission `REPORT_CARD_TEMPLATES_MANAGE` (seeded to admin; the owner decides on DoS); package ceiling respected.
- [ ] Audit entries + in-app notification events (§8.4).
- [ ] Tests: route integration (jest, `TZ=UTC`), permission matrix, concurrency (two editors), upload fuzzing (bad MIME, SVG with script, 10 MB).

**Exit:** API green; OpenAPI spec published in `docs/report-card-studio/api.md`.

### Phase 4: Block library and renderers (weeks 6–8, overlaps Phase 3)
**Goal:** one block set renders the card on screen, as PDF and on phones. The **Cambridge preset ships here.**

- [ ] React blocks (`components/ReportCard/blocks/*`):
  - header (3 variants), title, identity, qualification, results table, comments, decision, deliberation
  - grading scale, key, signatures, verification (real QR), footer, watermark
  - lines (rules, table, box), theme resolver, `fitTables` auto-fit, dense mode
- [ ] pdfkit twins for every block (`services/reportCardPdf/blocks/*`); same theme resolver; QR via the `qrcode` package.
- [ ] Phone card (`<PhoneReportCard>`) for student and parent dashboards, with QR.
- [ ] Legacy snapshot renderer kept for documents without `template_version_id`.
- [ ] **Golden image tests** (Playwright):
  - every preset × termly / annual × screen / PDF → PNG
  - pixel-diff tolerance ≤ 0.5%
- [ ] Cambridge: bind it to the Cambridge tenant's programmes once the owner confirms the open questions; per-subject comments + manual decision wired in the workbench.

**Exit:**
- Golden images approved.
- The QR decodes to the verification URL in tests.
- The Cambridge tenant can produce its annual cards (preset, no Studio yet).

### Phase 5: Studio shell and design system (weeks 8–9)
**Goal:** the frame users live in: fast, responsive, consistent.

- [ ] Route `/report-cards/templates/:id` → `<StudioPage>`; `/report-cards/templates` → manager. Lazy chunks (the Studio ≤ 180 KB gzip excluding the engine).
- [ ] Shell:
  - [ ] top bar, three panes, canvas bar, floating view bar
  - [ ] drawers, guide bar, ⋯ menu, badges
  - [ ] container queries, breakpoints as §8.1
- [ ] Store slice (§4.2), autosave hook `useTemplateDraft` (debounce, retry, offline IndexedDB, conflict dialog).
- [ ] Skeletons for shell, card, guide, inspector and manager (§8.3); delayed-skeleton helper `useDelayedFlag(150, 300)`.
- [ ] Notifications wiring: toast helpers (`notify.success / error / undo`), sticky warnings, NotificationBell events.
- [ ] Theme: system tokens, Auto / Light / Dark switch, card always light.
- [ ] `<InfoTip>` + glossary file; keyboard map dialog (`?`); ⌘K command menu (actions registry).
- [ ] Motion primitives (`<PaneTransition>`, `<StepTransition>`, `<FadeIn>`, reduced-motion aware).
- [ ] Tests: vitest for hooks (autosave state machine), RTL for shell states, Playwright responsive matrix (§8.1) in both themes.

**Exit:** the shell loads with skeletons, shows a real template card, saves drafts, and passes the responsive matrix.

### Phase 6: Guided steps and on-card editing (weeks 10–11)
**Goal:** proposal A plus B: guided setup and edit-on-the-card.

- [ ] **Step 1, Start:**
  - preset tiles with live thumbnails
  - smart start (keyword rules, list of changes, single undo)
  - "copy your old card" reference image beside the card (client-only, never uploaded)
- [ ] **Step 2, Marks:**
  - term method; self-balancing sliders
  - year method tiles with a live worked example
  - grade scales; pass marks or lines; overall average; groups counting; ranking
  - decision options (manual / rule)
- [ ] **Step 3, Design:** style, school colour entry point, orientation, block list (dnd-kit), add-block palette.
- [ ] **Step 4, Publish:** checklist with progress and fixes; dry-run panel; bindings chips; publish dialog.
- [ ] **On-card editing:**
  - text, columns, blocks (hover toolbar, insert, drag, double-click, keys)
  - number explanations, problems overlay
- [ ] Undo / redo (immer patches), toast Undo, suggestions panel with Apply / Apply all.
- [ ] Preview mode; full screen (native when allowed) with class pack (virtualised), keys, zoom modes.
- [ ] Rewrite the stale `ReportCardBuilder` tests; add RTL tests for each step; Playwright flows (from the prototype suites: edit / undo, sliders = 100, column select, publish).

**Exit:** a school admin completes steps 1–4 on a real tenant (staging) without help, in a moderated test.

### Phase 7: Brand kit, assets, lines, QR, phone (week 12)
**Goal:** "as customisable as possible, well maintained".

- [ ] Brand kit with **school / this card** scopes, ↺ reset per field, "follow the school brand again".
- [ ] Theme presets; colours (with contrast guard V12); fonts (allow list); sizes; title; margins; spacing; watermark.
- [ ] Lines and borders: hover label, click to edit, hidden placeholder, rail controls.
- [ ] Assets UI: upload with progress ring, server processing state, replace by clicking on the card, remove (blocked when in use by live), signatures and stamp.
- [ ] QR block settings (size, position, heading, link); required-block enforcement; phone card QR.
- [ ] Tests:
  - [ ] contrast suggestions
  - [ ] scope inheritance (school → card → reset)
  - [ ] asset errors
  - [ ] QR decode in Playwright for each preset

**Exit:** brand changes in one school template propagate to all its cards; overrides stay local; the QR decodes everywhere.

### Phase 8: Templates manager, versions, bindings, workflow (week 13)
**Goal:** manage many cards safely.

- [ ] Manager:
  - [ ] template cards (thumbnail, status, programmes, edited)
  - [ ] new from preset / duplicate / archive
  - [ ] **programme coverage** board (programmes without a card are flagged)
- [ ] Version history drawer: compare two versions (area-level diff); restore as a draft change (with Undo).
- [ ] Bindings: move a programme between templates (confirmation shows the affected classes and open cycles).
- [ ] Publish workflow integration:
  - [ ] Drafts of report cards in open cycles pick up the new version on next build.
  - [ ] Approved and published cards keep their snapshot.
  - [ ] The cycle page shows which template version each class uses.
- [ ] Notifications per §8.4; the stale-draft reminder (Reminder Hub item).

**Exit:** two templates per tenant, bindings moved, a version restored, notifications received; no approved card changed.

### Phase 9: Template-driven data entry and missing-data warnings (weeks 14–15)
**Goal:** whatever the card prints is easy to enter, and nothing is left missing by surprise (§11).

- [ ] Engine: `requirements(definition, cardKind)`; custom fields in the definition (V21) + the `custom_fields` block (React + pdfkit).
- [ ] Migrations: `report_card_inputs`, `report_card_input_overrides` (every tenant DB, with backups).
- [ ] API: requirements matrix, batch inputs (etag), import dry run / commit, export .xlsx, completeness, AI drafts, overrides (§11.4).
- [ ] Workbench **"Data to complete"** grid:
  - [ ] keyboard, paste, fill down, per-cell autosave
  - [ ] filters (missing only, my columns), comment drawer with token preview
- [ ] **"My comments"** for subject teachers; phone-friendly one-learner entry.
- [ ] **Fill-in on the card:** amber "Add" boxes in the preview, with "Next missing".
- [ ] Completeness rings and bars on learner, class and cycle; workbench blocking banner; Studio publish-impact warning.
- [ ] Approval gating (422 `MISSING_REQUIRED_DATA`) with one-item waivers and reasons.
- [ ] Notifications:
  - [ ] bell on cycle open, at 3 / 1 days before the deadline, escalation at 48 h, "ready to submit"
  - [ ] Reminder Hub kind `report_card_data_missing` (MIS change)
  - [ ] MIS Home attention card
- [ ] Loading / feedback states per §11.5; info icons on every requirement column.
- [ ] Tests:
  - [ ] requirement derivation per preset
  - [ ] grid keyboard / paste (RTL + Playwright)
  - [ ] import dry run with bad rows
  - [ ] gating and waivers
  - [ ] notification scheduling (fake timers)

**Exit:** on staging, a class goes from "34 missing" to "ready to submit" using only the grid and the fill-in on the card. Submission is refused while anything required is missing. Teachers receive one grouped reminder each, and the MIS Home card shows the counts.

### Phase 10: User guide, help centre, info content (week 16)
**Goal:** a new user succeeds alone.

- [ ] `<StudioWelcome>`, `<StudioTour>` (9 stops, interactive, resumable), `<StudioHelp>` (search, articles, clips).
- [ ] All glossary entries written and reviewed (English first; strings ready for Kinyarwanda and French).
- [ ] Empty states and error copy reviewed against Amashuri voice rules.
- [ ] Guide videos (Kokoro + puppeteer pipeline): "Set up your card in 5 minutes", "Brand and QR", "Publishing safely".
- [ ] Usability test with 3 admins (Cambridge DoS, Coding Academy admin, one new school); fix the top issues.

**Exit:** ≥ 2 of 3 testers finish setup in ≤ 30 min without help; tour completion ≥ 60% in the pilot.

### Phase 11: Hardening and rollout (week 17)
**Goal:** production quality.

- [ ] **Accessibility:** audit (axe + manual screen reader pass); Lighthouse ≥ 95.
- [ ] **Performance:** budgets in §15 met (profiling on a mid laptop, 40-learner class pack).
- [ ] **Security:** review (uploads, SVG, verify endpoint, IDOR across tenants, permission matrix).
- [ ] **Observability:** logs for publish / dry-run / upload; metric counters; Sentry breadcrumbs for Studio errors.
- [ ] **Rollout:**
  - [ ] Pilot: the Cambridge tenant with the flag on.
  - [ ] Then Coding Academy.
  - [ ] Then all tenants.
  - [ ] Legacy settings page linked as "Old settings" for one term, then removed.
- [ ] **Release notes** + the in-app "What's new" entry; deploy only on the owner's explicit "deploy".

**Exit:** §19 Definition of done met.

---

## 13. Testing strategy

| Layer | Tool | What | Gate |
|---|---|---|---|
| Engine unit | jest (shared package) | operators, validate, resolveTheme, explain; the 17 prototype checks; edge cases | 100% of operators covered, ≥ 90% lines |
| Parity | jest | v1 builders vs engine on golden cohorts | 0 diffs |
| Server integration | jest + test DB (MAMP MySQL 5.7, `TZ=UTC`; mind the FD_SETSIZE trap) | routes, permissions, concurrency, uploads, migrations | all green |
| Client unit / RTL | vitest + Testing Library | hooks (autosave, history), steps, inspector, InfoTip, tour | all green; `tsc -p tsconfig.app.json` clean |
| Visual | Playwright | golden images (screen + PDF), both themes | ≤ 0.5% diff |
| E2E | Playwright | first-run tour → setup → publish; conflict; offline; restore; bindings; QR decode (jsQR) | all green |
| Responsive | Playwright | §8.1 matrix × light / dark: no page scroll, one-row bars, card inside | all green |
| Accessibility | axe-core + manual | Studio, manager, dialogs, tour | 0 serious / critical issues |
| Performance | Playwright traces | edit → paint ≤ 100 ms p95; first meaningful paint ≤ 2.5 s on 4G Fast | met |

---

## 14. Security, privacy, multi-tenancy

- **Tenant isolation.** Every query runs inside the tenant context (`dbRouter`); caches are keyed by `tk()`; asset GETs check the tenant. IDOR tests try other tenants' ids.
- **Uploads.**
  - MIME sniffing, not just the extension.
  - Size limits; server resize; SVG sanitising; images served with `Content-Type` set and `X-Content-Type-Options: nosniff`.
- **No HTML in templates.** Labels and text are plain strings; tokens are a closed set (`{{student.preferred_name}}`, …).
- **Verification page.**
  - Shows minimal data: school, learner initials + class, term, status, issue date.
  - Rate limited; codes are random (≥ 64 bits), not sequential ids.
- **Audit.** Every publish, restore, binding and asset change.
- **AI drafts** of comments follow the existing AI usage control (super-admin switch > teacher mode > role) and need teacher approval before approval of the card.
- **Personal data.** Fixtures and screenshots use invented names; the dry run returns learner ids, and names only to authorised users.

---

## 15. Performance budgets

| Item | Budget |
|---|---|
| Studio route JS (gzip, excluding the shared engine) | ≤ 180 KB |
| Engine package (gzip) | ≤ 25 KB |
| Edit → card repaint (40 learners, 13 subjects, annual) | ≤ 100 ms p95 |
| `fitTables` per card | ≤ 8 ms |
| Open template (API, p95) | ≤ 600 ms |
| Dry run (40 learners) | ≤ 1.5 s |
| PDF single card | ≤ 400 ms; class pack 40 cards ≤ 12 s (streamed, progress toast) |
| Memory on the server for a class pack | ≤ 150 MB (pdfkit streaming; no headless browser) |

---

## 16. Rollout and release

1. **Feature flag** `studio.enabled` per tenant (app setting), default off.
2. **Shadow engine** (Phase 1): ≥ 1 week, 0 diffs, before `ENGINE_V2=on`.
3. **Migrations:** test DB → production tenant DBs, each with a timestamped backup (the same routine as the report-card workflow migrations).
4. **Pilot:** NGA Cambridge Program (Phase 4 preset, then data entry at Phase 9 and the full Studio with the guide at Phase 10). Daily check of support messages for the first week.
5. **General availability:** all tenants. The "Old settings" link stays for one term.
6. **Deploys:** pull requests per phase, with CI green. Merge and deploy only when the owner says "deploy".
7. **Rollback:**
   - Flag off returns users to the old pages.
   - Engine v2 off returns to the legacy builders (kept until GA + 1 term).
   - Migrations are additive (no drops) until GA + 1 term.

---

## 17. Timeline and staffing

### 17.1 Delivery with Claude Code (chosen)
Agents write the code. People decide, review, apply migrations, test and say "deploy".

| Stage | Agents (in parallel within a stage) | Phases | Wall-clock (agent) | Human gate after the stage |
|---|---|---|---|---|
| A | Engine developer | 1 | ~1–2 h | Owner glances at the parity design; nothing deployed |
| B | Backend data + API · Backend PDF blocks · Frontend platform | 2, 3, 4, 5 | ~3–5 h | – |
| C | Frontend Studio · Frontend data entry · Frontend user guide | 6, 7, 8, 9, 10 | ~3–5 h | – |
| D | Integration lead (typecheck, build, docs, testing handover) | 11 (no tests) | ~1–2 h | – |
| E | Completeness critic, then gap fixer | all | ~1–2 h | **Code review of the branch** (team lead) |
| F | **Testing** (deferred by the owner until all phases are done): engine parity on golden cohorts, API, E2E, visual, responsive, a11y | 12–13 | ~0.5–1 day agent + QA | Fix loop until green |
| G | Migrations on the test DB, then production tenant DBs with backups; shadow engine for ≥ 1 week | rollout | 1 week elapsed (mostly waiting) | Owner says "deploy" |

**Why this is fast:**
- **Parallel by ownership.** Each role owns directories, so stages run concurrently without merge conflicts.
- **Written contracts** (types, endpoints, registries) let later roles start without meetings.
- **The prototype is the specification**, so behaviour does not need to be rediscovered.
- **Testing runs in one batch** at the end, with a fix loop.

**What still takes calendar time:**
- Owner decisions (§20).
- Code review.
- The **one-week shadow run** of the new engine in production (a safety rule, not a build step).
- The pilot with the Cambridge school.

### 17.2 Reference: human-team estimate

| Week | Phase | E1 | E2 | D / QA |
|---|---|---|---|---|
| 1 | 0 Decisions | ADRs, golden data | ADRs, repo scaffolding | hi-fi designs |
| 2–3 | 1 Engine | operators, presets | adapter, shadow mode, parity tests | QA: parity review |
| 4 | 2 Data | migrations, conversion | models, resolveTemplate | QA: migration dry runs |
| 5–6 | 3 API | templates, publish, dry run | assets, verify, permissions, audit | QA: API matrix |
| 6–8 | 4 Blocks | React blocks | pdfkit blocks, golden images | D: block polish |
| 8–9 | 5 Shell | shell, layout, theme | store, autosave, skeletons, notifications | D: states, motion |
| 10–11 | 6 Steps and editing | steps 1–4 | on-card editing, preview / full screen | QA: E2E flows |
| 12 | 7 Brand | brand kit, lines | assets UI, QR | QA: visual |
| 13 | 8 Manager | manager, versions | bindings, workflow, notifications | QA: workflow |
| 14–15 | 9 Data entry | requirements, grid, fill-in, gating | inputs API, import / export, completeness, notifications, Reminder Hub kind | QA: entry flows, notifications |
| 16 | 10 Guide | tour, welcome | help centre, content | D: copy, videos; usability test |
| 17 | 11 Hardening | a11y, perf | security, observability, rollout | QA: regression |

**Milestones (human-team estimate):**
- **M1** (end of week 3): engine parity.
- **M2** (end of week 6): API complete.
- **M3** (end of week 8): Cambridge cards from the preset.
- **M4** (end of week 11): guided Studio usable.
- **M5** (end of week 15): data entry and warnings.
- **M6** (end of week 17): GA.

---

## 18. Risk register

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Engine changes numbers silently | medium | very high | Golden parity + 1-week shadow mode; approved snapshots immutable |
| Template too flexible → wrong cards | medium | high | Closed operator and block sets; validation V1–V20; contrast guard; dry run before publish |
| Screen ≠ PDF drift | medium | medium | Shared theme resolver; per-block twins; golden images on every PR |
| Migration issues across tenant DBs | low | high | Additive migrations, backups, dry-run conversion with diff, test DB first |
| Asset abuse (huge files, scripted SVG) | low | high | Server resize, sanitiser, limits, rate limits |
| Concurrent editors overwrite each other | medium | medium | etag concurrency + conflict dialog + audit |
| Scope creep (AI setup, free formulas) | high | medium | Out of scope (§2.3); backlog after this plan |
| Teachers miss data before deadlines | medium | high | Requirement-driven grid, fill-in on the card, grouped reminders, 48 h escalation, approval gating |
| Desktop performance with big classes | low | medium | Memoised engine per (definition hash, cohort); virtualised class pack |
| Cambridge open questions unanswered | medium | medium | Preset ships with adjustable defaults; questions in §20 |

---

## 19. Definition of done

A phase (and the release) is done when **all** of the following hold:

**Quality gates**
- [ ] Acceptance criteria of the phase met and demoed on staging.
- [ ] Every API call in the feature has a loading state (skeleton or inline), success feedback (toast) and an error state with a recovery action.
- [ ] Validation rules enforced client- and server-side, with clear inline messages.
- [ ] Tests green: unit, integration, visual, E2E, responsive matrix (light and dark), axe; `tsc -p tsconfig.app.json` clean.

**Design rules**
- [ ] Blue-only UI, no shadows, rounded-full buttons, Task Mentor tokens. The card exempt (school colours).
- [ ] Motion respects reduced motion.
- [ ] Info icons present for the glossary terms of the screens touched.
- [ ] Every item the card prints has an entry path (or a sync source), validation, a completeness signal and a reminder.
- [ ] Help articles updated.

**Release**
- [ ] No personal data in fixtures.
- [ ] Audit and notifications wired.
- [ ] Migrations applied with backups in every tenant DB (when the phase has migrations).
- [ ] Docs updated (`docs/report-card-studio/`); release note drafted.
- [ ] Owner sign-off; deploy only on the explicit "deploy".

---

## 20. Decisions needed before Phase 1

1. **Who can manage templates:** admin only, or also DoS (`REPORT_CARD_TEMPLATES_MANAGE`)? Package ceiling: all plans, or higher plans only?
2. **Cambridge specifics:**
   - the termly card layout
   - what makes up the term total (CW/HW/MD/EOT weights?)
   - the annual class-average definition
   - whether IGCSE and A Level need their own cards (A Level A\*–E)
3. **Decision rule:** manual by the class teacher, reviewed by the DoS? Or automatic for some programmes?
4. **Per-subject comments:** teacher only, or AI drafts allowed (under the AI policy)? Should a preferred-name field be added in the MIS?
5. **Verification page domain:** `verify.<school domain>` or `amashuri.com/verify/<code>`? What may it show?
6. **School colours on the card:** confirmed allowed (2026-11-29). Any limits for the national (TVET) layout?
7. **Languages for the Studio UI and the card labels:** English only at launch, or also Kinyarwanda and French?
8. **The old settings page:** remove after one term?
9. **Report deadlines:** default reminder days (3 and 1 before?) and quiet hours. Can an approver waive missing required items, and which ones?
10. **Custom fields:** may every school add them, or only some plans? Is there a maximum number per card?
