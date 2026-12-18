# Report Card Studio API

Base URL: `/api`. All endpoints need a signed-in user (`Authorization: Bearer <token>`) unless marked **public**. Every database query runs in the caller's tenant database; caches are keyed per tenant.

## Conventions

**Errors.** Every refusal is JSON `{ code, message, details? }`. Unknown failures are `500 INTERNAL` with `details.error_id` (also in the server log). The legacy transition routes add `success: false`.

| Code | HTTP | `details` |
|---|---|---|
| `FEATURE_DISABLED` | 404 | the school's `studio.enabled` is off |
| `NOT_FOUND` | 404 | |
| `VALIDATION` | 400 | `[{ path, message }]` |
| `INVALID_DEFINITION` | 400 / 413 / 422 | `ValidationIssue[]` |
| `INVALID_THEME` | 422 | `ValidationIssue[]` |
| `NAME_TAKEN` | 409 | |
| `CONFLICT` | 409 | drafts and brand: `{ server: { definition | theme, etag, updated_by, updated_by_name, updated_at } }`; inputs: `{ etag, cells }` |
| `PRECONDITION_REQUIRED` | 428 | `If-Match` missing although the resource has an etag |
| `BLOCKERS` | 422 | full `ValidationIssue[]` |
| `NO_BINDING` | 422 | publish with no binding |
| `SCOPE_UNKNOWN` | 422 | |
| `ARCHIVED` | 409 | |
| `IN_USE_BY_OPEN_CYCLE` | 409 | `{ cycles }` |
| `NO_CLASS_DATA` | 404 | no class with cards (the client shows the invented sample class) |
| `UNSUPPORTED_TYPE` | 415 | |
| `TOO_LARGE` | 413 | |
| `UNSAFE_SVG` | 422 | `{ reasons }` |
| `ASSET_IN_USE` | 409 | `{ used_by }` |
| `UPLOAD_FAILED` | 502 | file server unreachable |
| `MISSING_REQUIRED_DATA` | 422 | `{ cards: GateFailure[] }` |
| `INVALID_VALUES` | 422 | `{ errors: CellError[], etag }` |
| `CARD_LOCKED` | 409 | |
| `NOT_REQUIRED` | 422 | |
| `AI_DISABLED` | 403 | existing AI usage policy body |
| `RATE_LIMITED` | 429 | |
| `FORBIDDEN` | 403 | missing permission or bad signature |

**ETags.** Sent in the `ETag` header (quoted) and usually also in the body as `etag`. Send `If-Match: <etag>`; quotes and a `W/` prefix are accepted.

**Permissions.**
- **MANAGE** = `REPORT_CARD_TEMPLATES_MANAGE`.
- **VIEW** = `REPORT_CARDS_APPROVE` or MANAGE.
- **STAFF** = any of `REPORT_CARDS_VIEW_ALL`, `_EDIT`, `_CREATE`, `_COMMENT`, `_REVIEW`, `_APPROVE`, `_PUBLISH`, or MANAGE.

**Feature flag.** `studio.enabled` (app setting, JSON boolean, default `false`) gates every endpoint below except `GET/PUT /flags`, `GET/PUT /onboarding`, signed `GET /assets/:id` and the public verify endpoint. While off they answer `404 FEATURE_DISABLED`.

**Rate limits.** Uploads 20/h per user, dry runs 30/h per user, spreadsheet imports 30/h per user, public verify 60/min per IP.

**Engine types** (`shared/report-card-engine/src/types.ts`): `TemplateDefinition`, `Theme`, `ValidationIssue {path, code, message, severity: "blocker"|"warning", fix?}`, `Suggestion {id, level, text, detail, fix?}`, `CohortData`, `Requirement`.

---

## Templates: `/api/report-card-templates`

### `GET /flags`
Any signed-in user. → `{ studio_enabled: boolean, engine_v2: "off"|"shadow"|"on", can_view: boolean, can_manage: boolean }`

### `PUT /flags`
MANAGE. Body `{ studio_enabled: boolean }` → `{ studio_enabled, previous }`. Audited.

### `GET /onboarding` · `PUT /onboarding`
Any signed-in user; works with the Studio on or off. Personal tour state, stored as app setting `studio.onboarding.u<userId>`.
- `GET` → `{ onboarding: OnboardingState | null }`
- `PUT` body `OnboardingState` (≤ 1 KB, strict) → `{ onboarding }`. Errors: `VALIDATION`, `TOO_LARGE`.
- `OnboardingState = { version: 1, welcomed: boolean, tour: { status: "never"|"active"|"ended"|"done", stop: 0..99, furthest: 0..99 }, updated_at: ISO datetime }`

### `GET /`
VIEW. `?archived=1` includes archived templates.
→ `{ templates: [{ id, name, preset_of, status: "draft"|"active"|"archived", live: { version_id, version, published_at } | null, draft_dirty, draft_updated_at, draft_updated_by, draft_updated_by_name, bindings: Binding[], updated_at, thumbnail: { page, accent, blocks: BlockType[], components: string[] } | null }] }`

`Binding = { id, template_id, scope: "tenant"|"program"|"grade"|"class_group", scope_id: number | null (null for tenant), card_kind: "termly"|"annual"|"any" }`

### `POST /`
MANAGE. Body `{ from: "preset:normal"|"preset:tvet"|"preset:cambridge"|"template:<id>", name (3–120) }` → `201 TemplateDetail` + `ETag`. Errors: `VALIDATION`, `NAME_TAKEN`, `NOT_FOUND`.

`TemplateDetail = { id, name, preset_of, status, draft: TemplateDefinition | null, etag, draft_updated_at, draft_updated_by, draft_updated_by_name, draft_dirty, live: { version_id, version, definition, note, engine_version, published_at, published_by, published_by_name } | null, bindings: Binding[], brand: { theme, etag }, assets: Record<"asset:<id>", signedUrl>, created_at, updated_at }`

### `GET /presets`
VIEW. → `{ presets: [{ key, from, name, definition, thumbnail }] }`

### `GET /coverage`
VIEW. → `{ class_groups: [{ class_group_id, grade_id, program_id, template_id, template_name, version, binding }], uncovered: number }`

### `GET /resolve`
STAFF. Query `class_group_id` or `student_id` + `term` + `year`, optional `card_kind=termly|annual`.
→ `{ placement: { class_group_id, grade_id, program_id }, card_kind, template: { template_id, template_name, version_id, version, definition, binding } | null, legacy: boolean }`. `legacy: true` = no published template; the school's converted settings apply.

### `GET /brand` · `PATCH /brand`
- `GET` (STAFF) → `{ theme: Partial<Theme>, etag, updated_by, updated_at, assets }` + `ETag`.
- `PATCH` (MANAGE, `If-Match`) body `{ theme, merge?: boolean }` (default replaces the whole theme) → `{ theme, etag, updated_by, updated_at, changed: string[], previous: Partial<Theme>, assets }`. Errors: `INVALID_THEME`, `CONFLICT`, `PRECONDITION_REQUIRED`. Image changes notify the other managers.

### The logo without the Studio: `/report-cards/card-logo`
Used by the report card settings page, whatever `studio.enabled` says. Reads and writes the same brand kit (`theme.logo`, `logo_height` 24-220, `logo_max_width` 75-480), so Normal, TVET and Studio cards print one logo. Issued cards keep the logo and size they were approved with.
- `GET /report-cards/card-logo` (REPORT_CARDS_APPROVE or MANAGE) → `{ source: "card" | "builtin" | "none", url, logo_height, logo_max_width, etag, can_edit, school: { name, logo_url, has_documents_logo, can_edit } }`
- `PUT /report-cards/card-logo` (MANAGE, multipart `logo_height?`, `logo_max_width?`, `etag?`, then `file?`) → same body. Errors: `VALIDATION`, `PRECONDITION_REQUIRED`, `CONFLICT`, and those of `POST /assets`.
- `PUT /report-cards/card-logo/school` (MANAGE, multipart `file`) stores the picture as the school's Documents logo in the MIS, which also checks Manage schools.

The editor is `client/src/components/imageStudio` (`<ImageStudio source onSave onClose … />`): it takes any image and hands back a file, so any page can use it.

### Assets
- `GET /assets` (VIEW) `?kind=logo|accreditation_logo|signature|stamp` → `{ assets: AssetJson[] }`
- `POST /assets` (MANAGE, multipart; send `kind`, then `role?`, **then** `file`) → `201 { asset, deduped: false }` or `200 { asset, deduped: true }` when the same image exists. Type is detected from the bytes (PNG, JPEG, WebP, SVG); ≤ 2 MB and ≤ 4096 px. SVGs with scripts, `on*` handlers, `foreignObject`, entities, embedded content or external `href`/`url()` are refused. Errors: `UNSUPPORTED_TYPE`, `TOO_LARGE`, `UNSAFE_SVG`, `UPLOAD_FAILED`, `RATE_LIMITED`.
- `GET /assets/:id`: either `?tid&exp&sig` (signed; no session; the signature covers the tenant) or a signed-in STAFF user. Returns the bytes with `X-Content-Type-Options: nosniff`; SVGs also get a sandboxing CSP.
- `DELETE /assets/:id` (MANAGE) → `{ id, deleted: true }`. Error `ASSET_IN_USE` while a live version or the brand kit uses it.
- `POST /assets/:id/restore` (MANAGE) → `{ asset }` (Undo).

`AssetJson = { id, ref: "asset:<id>", kind, role, mime, width, height, bytes, sha256, url (signed), created_at, deleted }`

### `GET /audit`
VIEW. `?template_id&entity&before&limit (≤ 200)` → `{ entries }`

### Notifications
- `GET /notifications` `?all=1` includes read ones → `{ notifications: [{ id, kind, group_key, severity, title, message, link, data, read_at, created_at, updated_at }] }`
- `POST /notifications/read` body `{ ids: number[] | "all" }` → `{ updated }`
- Also shown in the top-bar bell through the staff alerts (while the Studio is on).

### `GET /:id`
VIEW. → `TemplateDetail` + `ETag`.

### `PATCH /:id`
MANAGE. Body `{ name }` (3–120) → `TemplateDetail`. Error `NAME_TAKEN`.

### `PATCH /:id/draft`
MANAGE, `If-Match` (required once the draft has an etag). Body `{ definition }` **or** `{ patch: JsonPatchOp[] }` (RFC 6902), plus optional `name` (3–120) which renames first (a taken name saves nothing).
→ `{ etag, saved_at, issues: ValidationIssue[], blockers: boolean }` + `ETag`. Blockers do not stop a draft save; an invalid shape does. Errors: `INVALID_DEFINITION`, `CONFLICT`, `PRECONDITION_REQUIRED`, `ARCHIVED`, `NAME_TAKEN`.

### `POST /:id/validate`
VIEW. Body `{ definition? }` (default: the stored draft) → `{ issues, blockers, suggestions, engine_version }`

### `POST /:id/dry-run`
VIEW, 30/h. Body `{ class_group_id?, term? (name or number), year?, view?: "termly"|"annual", definition? }`
→ `{ class_group, year, term, view, base: { label, template_id, version } | null, issues, blockers, compute_errors: { draft, live }, totals: { learners, changed, positions_changed, grades_changed, missing_marks, class_overall: { draft, live, delta } }, learners: [{ student_id, name, draft: Side | null, live: Side | null, delta_pct, position_changed, grade_changed, missing_marks: [{ subject, term }] }], averages: [{ subject, name, draft, live, delta }], moved_averages, overflow_hints }`
`Side = { total, max, pct, grade, position, position_of, decision }`. Errors: `NO_CLASS_DATA`, `RATE_LIMITED`.

### `POST /:id/publish`
MANAGE, optional `If-Match`. Body `{ note? (≤ 240) }` → `{ version_id, version, unchanged, areas: string[], detail: TemplateDetail }`. Runs in a transaction. Errors: `BLOCKERS` (details = all issues), `NO_BINDING`, `CONFLICT`, `ARCHIVED`.

### Versions
- `GET /:id/versions` (VIEW) → `{ versions: [{ id, version, note, engine_version, sha256, published_by, published_by_name, published_at, live }] }`
- `GET /:id/versions/:v` (VIEW) → `{ id, version, definition, note, published_at, live }`
- `POST /:id/versions/:v/restore` (MANAGE, optional `If-Match`) → `{ etag, previous: { definition, etag }, detail }`. Restores into the **draft**; Undo = `PATCH /:id/draft` with `previous.definition`.

### `PUT /:id/bindings`
MANAGE. Body `{ bindings: [{ scope, scope_id, card_kind }] }` or a bare array (≤ 500) → `{ bindings, moved: [{ scope, scope_id, card_kind, from_template_id, from_name }], previous }`. A scope bound to another template moves (in a transaction). Errors: `SCOPE_UNKNOWN`, `ARCHIVED`, `VALIDATION`.

### Archive
- `POST /:id/archive` (MANAGE) → `TemplateDetail` + `removed_bindings`. Error `IN_USE_BY_OPEN_CYCLE`.
- `POST /:id/unarchive` (MANAGE) body `{ bindings? }` (restores bindings for Undo) → `TemplateDetail`.

### `GET /:id/sample`
VIEW. `?class_group_id&term (name or number)&year`
→ `{ cohort: CohortData, subject_ids: Record<code, misSubjectId>, card_ids: Record<String(studentId), Record<termNo, cardId>>, term_names: Record<termNo, string>, class_group: { id, name, grade_name, program_name }, term, term_number, year, classes: [{ class_group_id, class_name, cards }], school: { name, tagline?, phone?, email?, district?, head_name?, verify_base } }`. Subject codes are the MIS module code when unique, else `S<id>`. Error `NO_CLASS_DATA`.

---

## Public verification

### `GET /api/report-card-verify/:code?v=<version>&tid=<tid>` (public)
No sign-in; 60/min per IP; not gated by the flag (printed cards stay verifiable). Reads only the school database named by `tid`.
→ `200 { status: "valid"|"replaced"|"withdrawn", code, school, learner_initials, class_name, term, academic_year, version, issued_at, current_version, version_matches }` · `404 NOT_FOUND` · `429 RATE_LIMITED`. Headers `Cache-Control: no-store`, `X-Robots-Tag: noindex`.

Client page: `/verify/:code` (`client/src/pages/ReportCardVerifyPage.tsx`).

---

## Data entry

Mounted before the existing routers on the same paths; they only match the paths below.

### `GET /api/report-cycles/:id/requirements?class_group_id`
VIEW_ALL / REVIEW / APPROVE / COMMENT / EDIT / CREATE.
→ `{ cycle: { id, class_group_id, class_name, term, academic_year, next_term_begins_on, deadline, hours_left, severity: "none"|"amber"|"red"|"overdue" }, template: { template_id, version_id, version, name } | null, card_kind, requirements: Requirement[], subjects: [{ subject_id, name, teacher_mis_ids }], learners: [CardCells & { name, registration_number }], totals: { learners, required, complete, missing, ready, pct }, me: { user_id, approver } }`

`CardCells = { report_card_id, student_id, status, etag, cells: Record<cellKey, Cell>, required, complete, missing }`
`Cell = { key, requirement, subject_id, value, state: "complete"|"missing"|"optional"|"waived"|"draft"|"invalid"|"synced"|"external", required, editable, source, error, warnings?, waiver?: { id, reason, by, at }, meta? }`
`cellKey` = the requirement key, or `subject_comment:<subjectId>`.

### `GET /api/report-cycles/:id/completeness`
→ `{ cycle, template, totals, learners: [{ report_card_id, student_id, status, required, complete, missing }], requirements: [{ key, label, required, entered_by, missing, optional_missing, waived, total }], people: [{ user_id, role, missing }] }`

### `GET /api/report-cycles/:id/inputs/export`
→ `.xlsx` with sheets Data, Lists, Help and a hidden `_keys` sheet.

### `POST /api/report-cycles/:id/inputs/import?dry_run=1`
Multipart `file` (≤ 5 MB, 30/h). Matches by registration number, then name.
→ `{ dry_run, counts: { rows, matched, changes, errors, saved?, failed? }, rows: [{ row, report_card_id, student_id, name, matched_by: "registration"|"name"|null, changes: [{ key, subject_id, from, to }], errors: [{ key, message }] }] }`

### `PATCH /api/report-cards/:id/inputs`
`If-Match` or `body.etag`. Body `{ changes: [{ key, subject_id?, value, approve? }] }` (1–500). A null or empty value clears the cell; `approve: true` approves an AI draft as it stands.
→ `200 { report_card_id, etag, saved: [{ key, subject_id, previous }], errors: CellError[], cells, complete, required, missing }` (partial saves allowed) · `422 INVALID_VALUES` only when nothing was saved · `409 CONFLICT { etag, cells }` · `409 CARD_LOCKED`.
`CellError = { key, subject_id, code: "NOT_REQUIRED"|"FORBIDDEN"|"INVALID"|"READ_ONLY", message }`

### `POST /api/report-cards/:id/inputs/ai-draft`
Existing AI usage policy (`requireAi("author")`). Body `{ targets: [{ key, subject_id? }] (≤ 40), tone?: "encouraging"|"balanced"|"concise", provider? }` → `{ drafted: [{ key, subject_id, text, provider }], skipped: [{ key, reason }], failed: [{ key, reason }], etag, cells }`. Drafts count as missing until a teacher approves them.

### `POST /api/report-cards/:id/overrides` · `DELETE /api/report-cards/:id/overrides/:oid`
REVIEW / APPROVE. Body `{ requirement_key, subject_id?, reason (3–240) }` → `201 { id, report_card_id, requirement_key, reason, created_by, created_at }`. `DELETE` → `{ id, removed: true }` (only a waiver of that card).

### Approval gate (existing routes, only while the Studio is on)
`POST /api/report-cards/transition` and `PATCH /api/report-cards/:id/status`, actions `review` and `approve`:
- every card failing → `422 { success: false, code: "MISSING_REQUIRED_DATA", message, details: { cards: GateFailure[] } }`;
- some failing → the rest go through; failing cards appear in `data.results` with `code: "MISSING_REQUIRED_DATA"` and `missing`.
- `GateFailure = { report_card_id, student_id, missing: [{ key, requirement, subject_id, state }] }`
- `review` skips items the head teacher enters; marks and attendance are checked by the existing readiness rules, not here.
- On approve: the snapshot gets `template_version_id` and a verification code; a proposed decision becomes `report_cards.decision` when that is null.

### Report cycles list (existing)
`GET /api/report-cycles?term&academic_year` now includes `id` in each class row's `cycle` object.

---

## Documents (`ReportCardDocument.studio`)

While the Studio is on, a document of a class bound to a school-published template carries:

```ts
studio?: {
  template_version_id: number;
  result: ResultSet;            // sliced to this learner (sliceResultForStudent)
  student_id: number;           // the report card id, as used in the engine cohort
  school?: SchoolDetails | null;
  brand?: Partial<Theme> | null;
  verification?: { code, version, url } | null;   // approved cards only
}
```
It is frozen into the approval snapshot. The PDF and the screen renderers draw it; legacy documents (and the converted "School card" v1) do not carry it.

## Gap-fix additions

### `POST /api/report-card-templates/:id/pdf`
Body `{ scope: "card" | "class", class_group_id?, term?: number | string, year?, view?: "termly" | "annual", definition?, student_id? }` (REPORT_CARDS_APPROVE or MANAGE, 40 per hour). Draws the template (the unsaved `definition` when sent, else the draft) on the chosen class in preview mode. `card` returns one learner's PDF; `class` streams the whole class (at most 120 cards) with `X-Card-Count`. Refusals: 422 `INVALID_DEFINITION` (blockers listed in `details`), 422 `NO_CLASS_DATA`. A pack that fails part way is cut off (the client reports it).

### `POST /api/report-card-templates/:id/publish-impact`
Body `{ definition? }` (APPROVE or MANAGE). Returns `{ added: [{ key, label, level }], removed: [{ key, label }], entries, classes: [{ class_group_id, class_name, term, academic_year, learners, subjects, entries }], truncated }`: the required workbench entries a publish adds in the classes with unpublished cards that use (or will use) the template. Publishing computes it first and, after the response, notifies each person of their own items (`requirements_added`).

### `GET /api/report-card-templates/class-templates?class_group_ids=1,2`
Any report card staff member. `{ classes: [{ class_group_id, termly, annual }] }`, each `{ template_id, template_name, version, version_id, card_kind, legacy } | null` (`legacy` = the converted School card, which still prints the old card).

### `POST /api/report-card-templates/events` · `GET /api/report-card-templates/metrics`
`POST { events: [{ name, n? }] }` (signed in, 120 per hour, 204) counts client usage as `client.<name>`. `GET` (MANAGE) returns `{ since, counters }`: per-tenant counters since the last restart (publish, pdf.card, pdf.class, dry_run, verify.<status>, client.*).

### `GET /api/report-cycles/:id/cards/:cardId/document`
Data-entry viewers. `{ document }`: the learner's live document (with `studio` and fresh `studio.asset_urls`) for "Fill in on the card".

### Documents
- `studio.asset_urls`: `"asset:<id>" -> signed URL` (relative to the API origin), refreshed on every serve by `withStudioAssetUrls(doc)` (`services/reportCardTemplates/studioDocuments.ts`), so learners and parents see uploaded logos, signatures and stamps.
- `student.preferred_name`: from the MIS roster (`preferred_name`, else `nickname`) when present.
- Year cards: a final-term card resolves the `annual` binding first; when that template prints a year block it is computed in the annual view for every builder (earlier terms loaded on demand). Otherwise the `termly` binding and view are used.
- One set of numbers: on a Studio card the document's own fields (subject totals, grades, ranks, averages, positions, the TVET decision) are overlaid from the template's result. `ENGINE_V2=off` turns that overlay off.
- Decisions: `report_cards.decision` (approved) wins over any rule, on every builder; unapproved cards show the class teacher's proposal. Waived required items print "–".

### Verification
`withdrawn` is now also returned for an approved card whose last transition was `unpublish`.

## Starting cards (library, blank, reference example)

### `POST /api/report-card-templates` (additions)
`from` also accepts `"blank"` (the engine's `blankDefinition()`, `preset_of: "blank"`) and `"library:<id>"` (a copy of that library card; 404 when missing or deleted).

### Library: `/api/report-card-templates/library`
One library for every school, stored in the **primary** school's database (`report_card_library`, read and written inside `runWithTenant(primary)`). Items never carry asset references (assets are tenant-local).
- `GET /library` (VIEW, any school) → `{ items: LibraryItem[], can_manage }`. `LibraryItem = { id, name, description, tags, preset_of, orientation, definition, source_school, version, updated_at }`. `can_manage` = caller in the primary school with `REPORT_CARD_LIBRARY_MANAGE`.
- `POST /library` body `{ template_id, name? (3–120), description? (≤ 300), tags? (≤ 6, each ≤ 24) }` → `201 { item, updated, removed_assets }`. Copies the template's **live** version; every `asset:<id>` becomes `null` (signature entries are dropped). Publishing the same template again updates its item (`version` + 1, `updated: true`). Errors: `FORBIDDEN` (not a library manager), `NOT_PUBLISHED` (422), `INVALID_DEFINITION` (422), `VALIDATION`, `NOT_FOUND`.
- `PATCH /library/:id` body `{ name?, description?, tags? }` → `{ item }`. `DELETE /library/:id` (soft) → `{ id, deleted: true }`. Library managers only. All writes audited (entity `library`).

### Reference example: `/api/report-card-templates/:id/reference`
MANAGE. One per template; a new upload replaces (soft-deletes) the previous one. Stored as an asset of kind `reference` (role `template:<id>`), never listed by `GET /assets`.
- `POST /:id/reference` multipart (optional fields, **then** `file`): PNG, JPEG, WebP or PDF sniffed from the bytes, ≤ 10 MB → `201 { reference }`. Errors: `UNSUPPORTED_TYPE` (415), `TOO_LARGE` (413), `VALIDATION`, `UPLOAD_FAILED`, `RATE_LIMITED` (uploads 20/h).
- `GET /:id` gains `reference: { asset_id, url (signed), mime, name } | null`.
- `DELETE /:id/reference` → `{ asset_id, deleted: true }` (404 when none).
- `POST /:id/reference/suggest` (10/h) → `{ suggestion: { preset: "normal"|"tvet"|"cambridge"|"blank", orientation, changes: [{ label, patch }], notes? } }`. A vision model (Gemini or OpenAI, under the school AI policy, feature `author`) reads the example. Each `patch` is a JSON Merge Patch (RFC 7386); the changes apply **in order to the template's draft** and the result has no blockers (changes that fail, or that touch images, are dropped). A turned page comes as its own first change. PDFs are rendered to PNG with `pdftoppm` when installed (`PDFTOPPM_PATH`). Errors: `AI_UNAVAILABLE` (422: AI off for the caller/school, or no provider that reads images; 502: the provider failed), `AI_NEEDS_IMAGE` (422), `NOT_FOUND` (no reference).

### `GET /flags` (additions)
`can_manage_library: boolean`, `ai_suggest_available: boolean` (MANAGE + AI allowed by policy + a vision provider configured), `ai_build_available: boolean` (same rule; see "Build from example").

## Build from example

### `POST /api/report-card-templates/:id/reference/build`
MANAGE, 10 builds an hour per person (`RATE_LIMITED`). Same AI policy gate as `/suggest` (feature `author`). Body `{ provider?: "gemini"|"openai"|"openrouter"|"glm"|"groq" }` (tried first; the rest follow). Optional `If-Match: <draft etag>`: when given and no longer current → `409 CONFLICT` (draft untouched).

A vision model reads the template's reference example (PDF: first page through `pdftoppm`) and describes it as a **CardSpec**; the engine's `buildFromSpec(spec)` maps that onto a whole, valid definition, which is **saved as the template's draft** (new etag, audit `reference_build` "built from the example by AI"). The card's own `layout.theme` (images, colours) is kept; the example's main colour wins. The draft is replaced, so the Studio confirms first and offers one Undo (re-save the previous draft with `PATCH /:id/draft`).

`200 { definition, built: string[], check: string[], provider, model, ms, draft_etag }`
- `built`: plain sentences on what was set ("Landscape page", "Columns per term: TOT, G.R, C.A", "Grading scale A* to U (9 bands)").
- `check`: what the person should look at ("Weights were not printed: kept 15/10/25/50", "AI note: …").

Providers: every configured provider that reads images, in `AI_PROVIDER_ORDER`, then the other vision-capable ones in the order Gemini, OpenAI, OpenRouter (free vision models only, `OPENROUTER_VISION_MODELS`, `:free` guard), GLM (`GLM_VISION_MODEL`, default `glm-4v-flash`; `glm-4.5v` when configured), Groq (`GROQ_VISION_MODEL`, default Llama 4 Scout). DeepSeek reads no images. 25 s per provider, 60 s in all; a reply that is not valid JSON (or not card-shaped) gets **one repair request** to the same provider, then the next provider is tried. Providers cooling down after quota errors are skipped.

Errors (`{ code, message, details? }`):
- `422 AI_UNAVAILABLE` — AI off (`details.reason`), no vision provider (`details.tried: []`), or every provider failed: `details.tried: [{ provider, model, outcome: "error"|"timeout"|"invalid_json"|"cooling_down"|"out_of_time", ms, message?, repaired? }]` (audit `reference_build_failed`; draft unchanged).
- `422 AI_NEEDS_IMAGE` (PDF without a converter), `404 NOT_FOUND` (no template / no reference), `409 ARCHIVED`, `409 CONFLICT`, `400 VALIDATION` (unknown body field or provider), `400 CANCELLED` (connection closed).

**Progress stream.** With `Accept: text/event-stream` the same route answers `200 text/event-stream`:
```
event: progress   data: { "stage": "reading"|"provider"|"building"|"saving"|"done", "provider"?, "model"?, "message", "elapsed_ms" }
event: result     data: { definition, built, check, provider, model, ms, draft_etag }
event: error      data: { "stage": "error", "status", "code", "message", "details"? }
```
`provider` stages repeat per provider tried (message "Trying Google Gemini", or "Asking … to fix its answer" for a repair). On failure a `progress` event with `stage: "error"` precedes the `error` event. `: ping` comment lines every 10 s. Closing the connection cancels the build; nothing is saved after a cancel.

### CardSpec (engine `CardSpec`, every field optional)
```
{ kind?: "normal"|"tvet"|"cambridge"|"other", orientation?: "portrait"|"landscape",
  header?: { variant?: "government"|"crest_contacts_accreditation"|"centered", has_accreditation_logo?, title_termly?, title_annual? },
  identity?: [{ field: "name"|"class"|"registration"|"year"|"term"|"program", label? }],
  qualification?: boolean,
  table?: { per_term?, year?, before?, after?, summary_rows?: string[], groups?: [{ label, counts_in_average? }] },
  components?: [{ code, label?, weight? }],
  grading?: { type?: "letters"|"competence", bands?: [{ letter, min }], pass_mark?, thresholds?: { <group label or key>: % } },
  comments?: { per_subject?, per_term?, class_teacher?, head_teacher? },
  decision?: { mode?: "none"|"manual"|"rule", options?: string[] },
  signatures?: string[], key?: boolean, deliberation?: boolean, conduct?: { max? }, colors?: { accent? },
  labels?: { <token>: printed heading }, formats?: { <token>: "int"|"autoN"|"fixedN" }, notes? }
```
Column tokens: `total, grade, class_avg, pct, max, position, weight, code, comment, teacher, comp:<CODE>`; summary rows `overall, totals, position, conduct, term_comment` (common synonyms such as TOT, G.R, C.A, rank are accepted). `labels` and `formats` are optional extensions. The preset is tvet when FA/CA/IA, competence, pass lines or a module weight column are seen; cambridge when A*/U-G letters or a TOT/G.R/C.A-per-term-plus-year table; else normal. Each part is applied to a copy and kept only when it adds no blocker; otherwise it is skipped and listed in `check`. Weights that do not add up to 100 are scaled; missing weights are kept (same parts as the preset) or split equally; a position column moves to the summary and turns ranking on; the lowest grade band is moved to 0; QR verification is always kept. The result always passes `validate()` with no blockers.

The model is asked for a strict-schema "wire" form (every field required, `""`/`0`/`[]` = not printed, thresholds and labels as arrays); `toCardSpec` (server) turns it into a CardSpec. An empty `per_term` means the table was not read and the preset's lanes are kept.
