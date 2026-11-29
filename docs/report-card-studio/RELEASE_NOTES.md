# Report Card Studio: release notes

**Version:** Report Card Studio 1.0 (engine 2.0.0, access manifest 2026.12.01.1)
**Branch:** `feat/report-card-studio`
**Status:** built and compiling; testing deferred to QA (see [TESTING_HANDOVER.md](TESTING_HANDOVER.md)). Deploy only on the owner's "deploy".

Everything is behind the per-school setting `studio.enabled` (off by default). With it off, schools keep today's pages and cards exactly as they are.

## For school admins

- **Design your own report card on one screen.** Open *Report cards → Templates*. Start from a ready card (Normal, TVET or Cambridge), describe your card in a sentence and let the Studio set it up, or put a photo of your old card next to the new one to copy it.
- **Four guided steps.** Start, Marks, Design, Publish. Each step explains itself, and every technical word has an info icon with a short explanation and a link to the help.
- **Edit on the card.** Click any text to change it, click a column, a line or a block to see its settings, drag blocks to reorder them, hide what you do not need. Every change can be undone (⌘Z), and the card updates as you type.
- **Marks your way.** Weighted parts with sliders that always add up to 100, how the year mark is made, grade scales (A* to U, A to F, Competent / Not yet competent), pass marks, ranking, the class average column and the promotion decision (none, the teacher chooses, or automatic).
- **Your school's look.** Colours, fonts, sizes, margins, lines and borders, logo, accreditation logo, signatures and stamp, for the whole school or for one card only. A contrast guard warns when text would be hard to read and fixes it in one click.
- **A QR code on every approved card.** Anyone can scan it to check the card is genuine. The check page shows only the school, the learner's initials, class, term, status and issue date.
- **Phone view.** See how families will read the card on a phone, in light or dark.
- **Publish safely.** A checklist, one-click fixes, and a dry run on a real class that shows whose results would change before you publish. Each publish is a numbered version; you can compare versions and restore an older one. Cards already approved never change.
- **Choose where each card is used.** The whole school, a programme, a grade or one class. The coverage board shows which card every class uses and flags classes without one.
- **Help when you need it.** A welcome on first use, a 2-minute tour, and a searchable help panel (press `?`).
- **Old settings** stay available from the templates page for one term.

## For teachers

- **"Data to complete"** in each class's workbench: a spreadsheet-style grid with everything the card needs (comments per subject, conduct, decisions, custom fields). Arrow keys, Tab, copy and paste from Excel, fill down, undo.
- **Write comments faster:** a comment editor with name tokens and a live preview, AI drafts where your school allows AI (a draft is never used until you approve it), and a *My comments* list that jumps to the next missing comment.
- **Fill in on the card:** every missing item shows as an "+ Add" box on a paper card.
- **Excel round trip:** download a template, fill it in offline, upload it, check the preview, then save (with Undo).
- **Nothing is missed by surprise:** a completeness ring per learner, a progress bar per class, reminders 3 days and 1 day before the deadline (never between 20:00 and 07:00), and a clear list of what still blocks submission.

## For approvers

- Submission and approval are refused while required items are missing; the message lists exactly what is missing and links to it.
- You may waive one missing item for a learner with a reason (it can be undone).
- Approving a card freezes it with its template version and gives it its verification code; reopening it marks the old code as replaced.

## For learners and parents

- Cards made from a school's own template look the same on screen, on the phone and in the PDF, and carry a QR code that proves they are genuine.

## For IT and operations

- New tables and columns, added by `server/migrations/sql/20261201-report-card-studio.sql` (hand-apply per tenant DB after a backup; idempotent).
- New permission `REPORT_CARD_TEMPLATES_MANAGE`, granted to admins; run `npm run access:publish`.
- New env vars: `ENGINE_V2` (default `shadow`), `REPORT_CARD_VERIFY_BASE_URL`, `REPORT_CARD_ASSET_SECRET`, `REPORT_CARD_STUDIO_JOBS`.
- Convert each school's current settings into "School card" v1 with `node dist/scripts/convertReportCardScheme.js` (`--dry-run` first).
- Shared calculation engine in `shared/report-card-engine`, vendored into server and client by `scripts/sync-report-card-engine.cjs`. In shadow mode it recomputes every card and logs any difference as `[engine-v2] diff`; switch `ENGINE_V2=on` after a clean week.
- Public endpoint `GET /api/report-card-verify/:code` and client page `/verify/:code`.
- MIS needs to accept Reminder Hub items of `source_type` `report_card_data_missing` from Task Mentor.

## Known limits

- On screen, learners and parents see the built-in crest instead of an uploaded logo (the PDF shows the logo). Staff see it everywhere.
- SVG and WebP images are left out of PDFs (PNG and JPEG work).
- Normal (non-TVET) year cards from a Studio template use the term view.
- English only; strings are grouped per feature for translation later.
