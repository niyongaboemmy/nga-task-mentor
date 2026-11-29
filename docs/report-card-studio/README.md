# Report Card Studio

The Report Card Studio lets a school design its own report card on one screen, publish it as an immutable version, choose which classes use it, and collect everything the card prints (comments, conduct, decisions, custom fields) before anyone can submit or approve it. The numbers on the card come from one shared calculation engine, and the same block library draws the card in the Studio, in the workbench, on phones and in the PDF.

The product name in every user-facing string is **Amashuri**.

- Plan: [`docs/REPORT_CARD_STUDIO_IMPLEMENTATION_PLAN.md`](../REPORT_CARD_STUDIO_IMPLEMENTATION_PLAN.md)
- Prototype (behavioural spec): [`prototype/`](prototype/)
- API reference: [`api.md`](api.md)
- What changed for users: [`RELEASE_NOTES.md`](RELEASE_NOTES.md)
- What QA must test (testing was deferred): [`TESTING_HANDOVER.md`](TESTING_HANDOVER.md)
- Help articles shown in the Studio: [`docs/studio-help/`](../studio-help/)

---

## 1. Architecture

```
shared/report-card-engine/src  (canonical, dependency-free TypeScript)
        │  node scripts/sync-report-card-engine.cjs
        ├──────────────► server/src/vendor/report-card-engine   (DO NOT EDIT)
        └──────────────► client/src/vendor/report-card-engine   (DO NOT EDIT)

Server (Express, per-tenant DB)                     Client (React 19, RTK)
───────────────────────────────                     ─────────────────────────────────────
routes/reportCardTemplates.ts  /api/report-card-templates ◄── features/reportCardStudio/api (studioApi)
routes/reportCardVerify.ts     /api/report-card-verify    ◄── pages/ReportCardVerifyPage (/verify/:code, public)
routes/reportCardInputs.ts     /api/report-cycles/:id/... ◄── features/reportCardDataEntry/api
                               /api/report-cards/:id/...
services/reportCardTemplates/* repository, resolve, brand,     features/reportCardStudio/*
                               assets, dry run, sample,        shell · store · steps · brand · manager
                               verification, notifications,   publish · guide · preview · inspector
                               studioDocuments (real cards)
services/reportCardInputs/*    requirements, gate, Excel,     features/reportCardDataEntry/*
                               AI drafts, reminders
services/reportCardEngineAdapter.ts  ENGINE_V2 shadow / on
services/reportCardPdf/*       pdfkit twin of every block     components/ReportCard/blocks/* (React blocks)
services/reportCardDocument.ts builds documents ──► applyEngineV2 ──► attachStudioPayloads
```

### How a real card is made

1. `buildCardDocuments` builds the legacy document exactly as before.
2. `applyEngineV2` (env `ENGINE_V2`) recomputes the numbers with the engine from the school's own settings (`schemeToDefinition`, compat `tm_legacy`). In `shadow` mode it logs differences as `[engine-v2] diff …` and serves the legacy numbers; in `on` mode it serves the engine numbers.
3. `attachStudioPayloads` (only while the school's `studio.enabled` is on) resolves the template for the class (class group > grade > programme > school; the card's own kind wins over "any"). When that template is a version the school published itself, the document gets `studio`: the engine `ResultSet` for the class sliced to this learner (`sliceResultForStudent`, never classmates' marks), the brand kit, the school block from MIS and the verification code of the approved snapshot.
   - The converted **"School card" v1** (made by the conversion CLI from today's settings) is deliberately **not** attached: it is the legacy card by construction, so a school sees no change until it publishes a card of its own.
   - TVET final-term cards use the annual view (earlier terms included). Normal cards always use the termly view (the legacy builder does not load earlier terms for Normal cards).
4. Renderers:
   - PDF: `reportCardDocumentPdf.ts` hands any document with a valid `studio` to `services/reportCardPdf` (single cards and class packs, mixed packs allowed).
   - Screen: `components/ReportCard/ReportCardDocumentView.tsx` hands it to `StudioDocumentView` (React blocks). This covers the workbench preview, the student and the parent views.
   - An unapproved card prints `PROVISIONAL` and no QR. An approved card prints its own QR code; an approved card from before the Studio falls back to the legacy verification link.
5. On approval, `writeSnapshot` gives a Studio document its 80-bit verification code *before* the stored PDF is drawn (`prepareSnapshotVerification` / `recordSnapshotCode`), so the frozen payload and the stored PDF print the card's own QR. The snapshot row records `template_version_id` and the code; the approval hook (`assignVerification`) fills the code for any snapshot that still has none. Reopening a card makes its old code answer `replaced`.

### Feature switches

| Switch | Where | Default | Effect |
|---|---|---|---|
| `studio.enabled` | app setting per tenant DB (JSON boolean) | `false` | Gates the Studio UI, every `/api/report-card-templates` endpoint except `/flags`, `/onboarding`, signed asset GETs and the public verify endpoint, the data-entry endpoints, the V23 approval gate, the bell notifications and `studio` on documents. Off = the old pages and cards, unchanged. |
| `ENGINE_V2` | server env | `shadow` | `off` legacy only; `shadow` legacy served + differences logged; `on` engine numbers served. Any engine error falls back to legacy. |
| `REPORT_CARD_STUDIO_JOBS` | server env | on | `off` stops the missing-data reminder and stale-draft job. |

Turn the Studio on for a school with `PUT /api/report-card-templates/flags {"studio_enabled": true}` (needs `REPORT_CARD_TEMPLATES_MANAGE`) or by setting app setting `studio.enabled` to `true` in that tenant's database.

---

## 2. File map by role

### Engine (Phase 1)
- `shared/report-card-engine/src/*.ts` (14 files): types, registry (closed sets, English names), operators, format, compute, validate (V1–V15, V21), suggestions + fixes, edits, theme, verification, requirements (V22), presets, checks.
- `scripts/sync-report-card-engine.cjs` (`--check` for CI), `scripts/report-card-engine-checks.cjs` (17 prototype checks).
- `server/src/services/reportCardEngineAdapter.ts`: `engineV2Mode`, `schemeToDefinition`, `applyEngineV2`, exported `tvetStored` / `normalStored`.

### Backend: data model and API (Phases 2, 3, 8, 9)
- `server/migrations/20261201100000-report-card-studio.js`, `server/migrations/sql/20261201-report-card-studio.sql`
- `server/src/models/ReportCardTemplate.models.ts` (registered in `server/src/index.ts`)
- `server/src/routes/reportCardTemplates.ts`, `reportCardVerify.ts`, `reportCardInputs.ts`
- `server/src/services/reportCardTemplates/`: `repository`, `definition` (zod envelope, JSON Patch, V16 images), `resolve`, `brand`, `assets`, `dryRun`, `sample`, `verification`, `notifications`, `audit`, `flags`, `people`, `conversion`, `errors`, `strings`, plus integration files `studioDocuments.ts`, `school.ts`, `onboarding.ts`
- `server/src/services/reportCardInputs/`: `service`, `values`, `context`, `permissions`, `gating`, `excel`, `aiDrafts`, `reminders`
- `server/src/scripts/convertReportCardScheme.ts` (CLI)
- Permission `REPORT_CARD_TEMPLATES_MANAGE` in `constants/permissions.ts` and `access/manifest.ts` (manifest `2026.12.01.1`)

### Backend: PDF (Phase 4)
- `server/src/services/reportCardPdf/` (render, blocks, document bridge, assets, fonts, strings); dispatch in `services/reportCardDocumentPdf.ts`.

### Frontend platform (Phases 4, 5)
- `client/src/components/ReportCard/blocks/` (17 block renderers, `ReportCardView`, `PhoneReportCard`)
- `client/src/features/reportCardStudio/{shell,store,api,hooks,ui,glossary,commands}`; Redux slice `studio` in `client/src/store/index.ts`

### Frontend Studio A, B, C (Phases 6, 7, 8)
- A: `features/reportCardStudio/{steps,canvas,inspector,preview}`
- B: `features/reportCardStudio/brand`
- C: `features/reportCardStudio/{manager,publish}`

### Frontend data entry (Phase 9)
- `client/src/features/reportCardDataEntry/**`; mounted in `pages/ReportCardWorkbenchPage.tsx` and `pages/ReportCardsPage.tsx`

### Frontend guide (Phase 10)
- `features/reportCardStudio/guide/**`; articles in `docs/studio-help/*.md`, bundled by `guide/help/build-help.cjs` (`--check` for CI)

### Integration (Phase 11)
- `client/src/features/reportCardStudio/integration.tsx`: registers Phases 6, 7, 8, 10 once; puts the brand kit into the Design step; adds the `brand.open` command.
- `client/src/features/reportCardStudio/shell/StudioShell.tsx`: integration import, Phase 6 full screen, Phase 8 publish dialog + overlays + publish commands, Phase 10 guide host.
- `client/src/features/reportCardStudio/shell/StudioEntry.tsx`: Phase 8 manager page, manager + guide registrations.
- `client/src/features/reportCardStudio/api/studioApi.ts` + `api/types.ts` + `api/errors.ts`: aligned with the server.
- `client/src/pages/ReportCardVerifyPage.tsx` + `App.tsx` (public `/verify/:code`).
- `client/src/components/ReportCard/StudioDocumentView.tsx`, `studioPayload.ts`, `ReportCardDocumentView.tsx`.
- Reminder links in `pages/ReportCardsPage.tsx` and `pages/ReportCardWorkbenchPage.tsx`.
- Server: `studioDocuments.ts`, `school.ts`, `onboarding.ts`, snapshot codes in `services/reportCardSnapshot.service.ts` + `verification.ts`, `studio: false` build option for the sample, bell alerts in `services/reportCardAlerts.ts`, cycle `id` in `controllers/reportCardWorkflow.controller.ts`, `.env.example`.

---

## 3. Environment variables (server)

| Variable | Default | Purpose |
|---|---|---|
| `ENGINE_V2` | `shadow` | Engine in document building (see above). |
| `REPORT_CARD_VERIFY_BASE_URL` | `${CLIENT_URL}/verify`, then `${FRONTEND_URL}/verify` | Base of QR links. Must point at the client route `/verify/:code`, including the client's base path if it is served under one. Links are `${base}/${code}?v=${version}&tid=${tid}`. |
| `CLIENT_URL` / `FRONTEND_URL` | — | Used for the default verify base. |
| `REPORT_CARD_ASSET_SECRET` | `JWT_SECRET` | HMAC key for signed brand-image URLs. With neither set a random per-process key is used (URLs stop working after a restart, never forgeable). |
| `REPORT_CARD_STUDIO_JOBS` | on | `off` disables reminders and stale-draft notices. |

All four are in `server/.env.example`. Add them to the deploy setup as well.

---

## 4. Migrations: apply per tenant, with backups

The migration is additive and idempotent: 11 new tables, new columns on `report_cards` and `report_card_snapshots`, the category columns widened from ENUM to `VARCHAR(16)`, and the new permission granted to the admin role.

`npm run migrate` does not work on the production host, so hand-apply the SQL file in **every tenant database** (the primary NGA database and every tenant DB from the registry):

```bash
# 1. Back up (per tenant DB), timestamped
TS=$(date +%Y%m%d-%H%M%S)
mysqldump --single-transaction <db> report_cards report_card_snapshots report_card_assessments \
  subject_assessment_mappings permissions role_permissions app_settings > ~/backups/<db>-rcs-$TS.sql

# 2. Apply (safe to re-run)
mysql <db> < server/migrations/sql/20261201-report-card-studio.sql

# 3. Check
mysql <db> -e "SHOW TABLES LIKE 'report_card_template%'; SHOW COLUMNS FROM report_card_snapshots LIKE 'verification_code';"
```

On a test database you can use `npx sequelize-cli db:migrate` instead (`20261201100000-report-card-studio.js` has the same result). Production is MySQL 8.4 and tests are 5.7: reserved words are backticked in both files.

Rollback: the feature flag off returns everyone to the old pages; `ENGINE_V2=off` returns the legacy numbers. Do not drop the new tables until GA + one term.

---

## 5. Rollout steps

1. Back up and apply the SQL in every tenant DB (section 4).
2. Deploy server and client (only on the owner's explicit "deploy").
3. Convert today's settings into "School card" v1 per tenant:
   `node dist/scripts/convertReportCardScheme.js --dry-run`, check the output, then run it without `--dry-run` (add `--tid N` for one tenant). It is idempotent and reports drift on later runs.
4. `npm run access:publish` (manifest `2026.12.01.1`, new capability `REPORT_CARD_TEMPLATES_MANAGE`).
5. Keep `ENGINE_V2=shadow` for at least one week; watch the logs for `[engine-v2] diff`. Switch to `on` after a clean week.
6. Pilot: turn `studio.enabled` on for the NGA Cambridge Program tenant, then the Coding Academy, then all tenants.
7. MIS: accept the Reminder Hub `source_type` `report_card_data_missing` from `source_app` `taskmentor` (until then, the reminder batches are refused and a warning is logged; in-app bell notices still work).
8. Keep the "Old settings" link (`/report-cards/templates?view=old`) for one term, then remove the old page.

---

## 6. Decided defaults (plan section 20)

1. **Permission.** New `REPORT_CARD_TEMPLATES_MANAGE`, granted to the admin role by the migration. `REPORT_CARDS_APPROVE` may view templates and run dry runs.
2. **Cambridge.** The termly card is the same table with one term. Term TOT comes from components CW / HW / MD / EOT, default 15 / 10 / 25 / 50 (editable). The annual class average is the mean of the learners' annual %. Templates bind per programme.
3. **Decision.** Manual: the class teacher proposes, the reviewer approves (a proposal becomes `report_cards.decision` on approval).
4. **Comments.** Per-subject comments by teachers. AI drafts are allowed under the existing AI usage policy and count as missing until a teacher approves them. The preferred name falls back to the first name with a warning.
5. **Verification.** Base URL from `REPORT_CARD_VERIFY_BASE_URL` (default `${CLIENT_URL}/verify`). The public page shows school, learner initials, class, term, status (`valid` | `replaced` | `withdrawn`) and issue date. Codes are random 80-bit Crockford base32.
6. **School colours** on the card are allowed. The card is always light paper; the Studio and app UI stay blue only.
7. **Language.** English only; each feature keeps its user-facing strings in one module (`ui/strings.ts`, `steps/strings.ts`, `brand/strings.ts`, `manager/strings.ts`, `publish/strings.ts`, `guide/strings.ts`, `reportCardDataEntry/strings.ts`, server `reportCardTemplates/strings.ts`, `reportCardPdf/strings.ts`, `integration.tsx` `INTEGRATION_STRINGS`, the verify page `S`).
8. **Old settings page** kept, linked as "Old settings".
9. **Reminders** 3 and 1 days before the cycle deadline, escalation at 48 h, quiet hours 20:00–07:00. Approvers may waive any one missing required item with a reason.
10. **Custom fields** allowed for all plans, at most 12 per template.

---

## 7. Known limits and open items

- **Brand images for students and parents.** The screen card fetches `asset:<id>` images with the signed-in user's token; `GET /assets/:id` without a signature needs a staff permission, so learners and parents see the built-in crest instead of an uploaded logo on screen (the PDF is not affected). Fix: return fresh signed URLs (`assetUrlMap`) with the documents served to students and parents.
- **SVG / WebP in PDFs.** pdfkit draws PNG and JPEG only; SVG and WebP uploads are left out of PDFs with a warning until a PNG rendition is stored (needs an image library; none may be added now).
- **Normal annual cards** from a Studio template use the termly view (earlier terms are only loaded for TVET final-term cards).
- **Unpublishing** an approved card leaves its code `valid` (no product decision yet on `withdrawn`).
- **Programme bindings** rely on MIS `/academics/class-groups` carrying `program_id` (or `programme_id`); not verified against MIS.
- `shell/FullScreenPreview.tsx`, `shell/PublishDialog.tsx` and `shell/TemplatesManager.tsx` are no longer mounted (replaced by `preview/`, `publish/` and `manager/`); they can be deleted in a clean-up PR.
- The welcome animation is drawn with framer-motion; the three guide videos are not produced yet.
- CI should run `node scripts/sync-report-card-engine.cjs --check` and `node client/src/features/reportCardStudio/guide/help/build-help.cjs --check`.
