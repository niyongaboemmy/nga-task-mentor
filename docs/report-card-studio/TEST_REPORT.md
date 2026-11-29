# Report Card Studio: test report (quick pass)

Date: 2026-11-29 · Branch: `feat/report-card-studio` (worktree `nga-task-mentor-report-card-studio`, not committed)

**Scope.** The owner asked for a **quick** test pass to save resources.
- Five area testers wrote the tests and fixed bugs. Their run was stopped early once the client unit tester had finished.
- Every test they wrote was then run once.
- The full client suite was run.
- The two regressions found were fixed.
- **Not run** in the final pass: the full server jest suite, the Playwright responsive, visual and accessibility suites (written, see below), and a production-like run with real school data.

## Results

| Suite | Command | Result |
|---|---|---|
| Server: Studio and engine (11 files: engine operators, validation, scheme conversion, parity, DB parity, templates API, data entry, tenancy, PDF, PDF assets, class pack) | `cd server && TZ=UTC npx jest --runInBand --forceExit reportCardEngine reportCardStudio` | **588 / 588 passed** |
| Client: Studio, data entry, user guide (16 files) | `cd client && npx vitest run src/tests/studio src/tests/dataEntry src/tests/guide` | **219 / 219 passed** |
| Client: full suite | `cd client && npx vitest run` | 1085 / 1090 passed. The 5 failures are all `ReportCardBuilder.test.tsx`, which **already fails on main** |
| E2E smoke: Studio flows + data entry (Playwright, mocked API) | `cd client && npx vite --port 5174` then `npx playwright test -c e2e/studio/playwright.studio.config.ts studio-flows data-entry` | **28 / 28 passed** (2.2 min) |
| Server activity relay | `cd server && TZ=UTC npx jest activityRelay` | 10 / 10 passed |
| Engine checks (17 printed-card numbers) | `node scripts/report-card-engine-checks.cjs` | 17 / 17 |
| Engine copies in sync | `node scripts/sync-report-card-engine.cjs --check` | up to date |
| Typecheck | `cd server && npx tsc --noEmit -p tsconfig.json` · `cd client && npx tsc --noEmit -p tsconfig.app.json` | 0 errors · 0 errors |
| Production build | `cd client && npx vite build` | builds (18 s) |

**Server integration tests** use an isolated database, `taskmentor_studio_test`, on local MySQL 3306. It is a copy of `taskmentor_dev` with `server/migrations/sql/20261201-report-card-studio.sql` applied, configured in the git-ignored `server/.env`. The dev database was not changed.

## Bugs found and fixed during testing

**Engine and parity**
- With `tm_legacy`, the Normal overall average (and so class averages and positions) could differ from the old system by 0.01 when a mean landed exactly on .005. The summing order now matches the old system.
- With `tm_legacy`, `sum_of_terms` did not round the year maximum. For example, a module weight of 33.33 gave 166.64999… instead of 166.65.
- The adapter turned an **approved "Promoted"** into "Graduated" for Level 5 classes. Only a rule-derived Promoted becomes Graduated now.
- Scheme conversion created duplicate group keys for names that differ only in case ("Core Subjects" / "core subjects"), and kept `<` and `>` in labels.
- Slider balancing could make the last component's weight negative. The same bug exists in the prototype.
- The brand value "false" / "no" for striped rows was read as true.

**Client**
- **Data entry:** undoing a bulk edit that contained one refused value cleared that cell's saved value on the server.
- **Paste preview:** values that broke the rules (min/max, length, step) were listed as valid and only failed after saving.
- **Skeleton timing (`useDelayedFlag`):** a race could bring the skeleton back over content that had just loaded.
- **InfoTip:** Esc did not close a pinned bubble (focus reopened it), and did nothing for bubbles opened by hover or focus.
- **Accessibility:**
  - The publish note field's accessible name included its character counter.
  - The column move buttons' accessible names included the arrow glyphs.

**Regressions this branch caused (found in the final pass)**
- `activityCatalog.test`: the new routes `/report-cards/templates/:id` and `/verify/:code` were not named in the activity catalog. Both catalog copies (client and server) are updated. `/verify/:code` is marked public: anyone scanning a QR code can open it without signing in.
- `ReportCardTemplates.test` (7 tests): the templates page waited for the Studio code to load before showing anything. The page now checks the Studio flag itself:
  - With the Studio **off**, the old page renders immediately and no Studio code loads. This is better for every school that doesn't have the Studio yet.
  - With the Studio **on**, the manager loads as before.
  - The old tests now state that they cover the Studio-off page.

The other three area testers (server API, PDF, end-to-end) also fixed bugs while working. They were stopped before reporting, so their fixes are in the code and covered by the passing suites above but not itemised here.

## Tests written but not run in this quick pass

| Suite | Covers |
|---|---|
| `client/e2e/studio/responsive.spec.ts` | 9 screen sizes × light/dark: no page scroll, one-row bars, drawers, card inside the canvas |
| `client/e2e/studio/visual.spec.ts` | Screenshot baselines (3 presets + manager, light and dark), in `client/e2e/studio/__screenshots__/` |
| `client/e2e/studio/a11y.spec.ts` | Accessible names, focus trap, Esc, focus outline, aria-busy, contrast, no shadows or off-palette colours, rounded-full buttons |
| Full server jest suite | Regression check of the rest of Task Mentor |

**Re-run them before release:**
```
cd client && npx vite --port 5174
npx playwright test -c e2e/studio/playwright.studio.config.ts
cd ../server && TZ=UTC npx jest
```

## Still needs a person
- **Golden parity on real anonymised production classes.**
  - The DB parity test ran on the local test copy.
  - Run `ENGINE_V2=shadow` in production for ≥ 1 week and read the `[engine-v2] diff` logs before switching to `on`.
- **Production migration:** apply `server/migrations/sql/20261201-report-card-studio.sql` in **every tenant database**, with a backup first.
- **MIS:** accept the Reminder Hub source types `report_card_data_missing` and `report_card_template_stale`, and add the MIS Home "Report card data" card.
- **Guide videos;** the decisions listed in `README.md` (withdrawn status, year cards for "any" bindings, the "New card" tile exemption).
- **Deploy** only on the owner's "deploy".
