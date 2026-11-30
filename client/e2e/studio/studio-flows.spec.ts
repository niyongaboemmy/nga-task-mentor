/**
 * E2E: Report Card Studio main flows, against the Vite dev server with every
 * API call mocked (fixtures/studio/mockStudio.ts). Manager = a user with
 * REPORT_CARD_TEMPLATES_MANAGE; viewer = REPORT_CARDS_APPROVE only.
 */
import { test, expect } from "@playwright/test";
import { defaultTemplates, mockStudio } from "../fixtures/studio/mockStudio";
import { JSQR_PATH, MOD, card, dismissHints, expectToast, openStudio, toasts } from "./helpers";

test.describe("Templates manager", () => {
  test("shows a skeleton, then one card per template", async ({ page }) => {
    await mockStudio(page, { delay: 900 });
    await page.goto("/taskmentor/report-cards/templates");
    // The skeleton appears while the list is loading (after the 150 ms delay)...
    await expect(page.locator('[aria-busy="true"]').first()).toBeVisible();
    // ...then the cards.
    await expect(page.getByRole("heading", { name: "Hillside termly card" })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("heading", { name: "Hillside TVET card" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Hillside Cambridge card" })).toBeVisible();
    await expect(page.getByText("Live v1")).toBeVisible();
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  });

  test("Open goes to the Studio for that template", async ({ page }) => {
    await mockStudio(page);
    await page.goto("/taskmentor/report-cards/templates");
    const first = page.getByRole("article").filter({ hasText: "Hillside termly card" });
    await first.getByRole("button", { name: "Open" }).or(first.getByRole("link", { name: "Open" })).first().click();
    await expect(page).toHaveURL(/\/report-cards\/templates\/11$/);
    await expect(card(page)).toBeVisible({ timeout: 20_000 });
  });
});

test.describe("Studio shell", () => {
  test("shows the shell skeleton while the template loads, then the card", async ({ page }) => {
    await mockStudio(page, { delay: 1200 });
    await page.goto("/taskmentor/report-cards/templates/11");
    await expect(page.locator('.rcs-root [aria-busy="true"]').first()).toBeVisible();
    await expect(card(page)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("textbox", { name: "Template name" })).toHaveValue("Hillside termly card");
  });

  test("steps 1 to 4 with Next and Back", async ({ page }) => {
    await openStudio(page);
    const steps = page.getByRole("list", { name: "Steps" });
    // A finished step shows a check mark instead of its number, so match the step by its name.
    const step = (n: string) => steps.getByRole("button", { name: new RegExp(`${n}$`) });
    await expect(step("Start")).toHaveAttribute("aria-current", "step");
    const guide = page.getByRole("complementary", { name: "Steps" });
    await guide.getByRole("button", { name: "Next: Marks" }).click();
    await expect(step("Marks")).toHaveAttribute("aria-current", "step");
    await expect(guide.getByText("Step 2 of 4")).toBeVisible();
    await guide.getByRole("button", { name: /^Next: / }).click();
    await expect(step("Design")).toHaveAttribute("aria-current", "step");
    await guide.getByRole("button", { name: /^Next: / }).click();
    await expect(step("Publish")).toHaveAttribute("aria-current", "step");
    await expect(guide.getByText("Step 4 of 4")).toBeVisible();
    await guide.getByRole("button", { name: "Back", exact: true }).click();
    await expect(step("Design")).toHaveAttribute("aria-current", "step");
    // The step pills jump directly too.
    await step("Start").click();
    await expect(guide.getByRole("button", { name: "Back", exact: true })).toBeDisabled();
  });

  test("smart start applies the description as one undoable change", async ({ page }) => {
    const mock = await openStudio(page);
    await page.getByRole("button", { name: 'Add "landscape" to the description' }).click();
    await page.getByRole("button", { name: 'Add "no position" to the description' }).click();
    await expect(page.getByRole("textbox", { name: "Describe your card" })).toHaveValue("landscape, no position");
    await page.getByRole("button", { name: "Set it up for me" }).click();
    await expect(card(page)).toHaveClass(/landscape/);
    // One step of undo puts everything back.
    await page.getByRole("button", { name: "Undo (⌘Z)" }).click();
    await expect(card(page)).toHaveClass(/portrait/);
    await page.getByRole("button", { name: "Redo (⇧⌘Z)" }).click();
    await expect(card(page)).toHaveClass(/landscape/);
    // And it autosaves.
    await expect.poll(() => mock.saves(), { timeout: 10_000 }).toBeGreaterThan(0);
  });

  test("on-card text edit: Enter saves, ⌘Z undoes, ⇧⌘Z redoes", async ({ page }) => {
    const mock = await openStudio(page);
    await dismissHints(page);
    const title = card(page).locator('[data-block] [data-edit^="block:"][data-edit$=":annual"]').first();
    await expect(title).toHaveText("END OF YEAR REPORT CARD");
    await title.click();
    const editor = page.locator(".rcs-inline, [data-inline-editor]").first().or(page.getByRole("textbox", { name: /text/i }).last());
    await expect(editor).toBeVisible();
    await editor.fill("ANNUAL REPORT");
    await editor.press("Enter");
    await expect(title).toHaveText("ANNUAL REPORT");
    await page.locator("body").click({ position: { x: 5, y: 450 } }).catch(() => undefined);
    await page.keyboard.press(`${MOD}+z`);
    await expect(title).toHaveText("END OF YEAR REPORT CARD");
    await page.keyboard.press(`${MOD}+Shift+z`);
    await expect(title).toHaveText("ANNUAL REPORT");
    await expect.poll(() => mock.calls.some((c) => c.method === "PATCH" && JSON.stringify(c.body).includes("ANNUAL REPORT")), { timeout: 10_000 }).toBe(true);
  });

  test("clicking a column heading opens the column inspector", async ({ page }) => {
    await openStudio(page);
    await dismissHints(page);
    await card(page).locator("th[data-col]").filter({ hasText: "Grade" }).first().click({ position: { x: 12, y: 10 } });
    const props = page.getByRole("complementary", { name: "Properties" });
    await expect(props.getByText(/^Column ·/)).toBeVisible();
    await expect(props.getByRole("heading", { name: "Grade / competence" })).toBeVisible();
    await expect(props.getByRole("textbox", { name: "Heading" })).toHaveValue("Grade");
  });

  test("hovering a line names it; clicking opens the line inspector and thickness changes the card", async ({ page }) => {
    await openStudio(page);
    await dismissHints(page);
    const rule = card(page).locator('.rl[data-line="title_rule"]').first();
    await rule.scrollIntoViewIfNeeded();
    await rule.hover();
    await expect(page.locator(".rcs-hovertag")).toContainText("Line under the title");
    await rule.click();
    const props = page.getByRole("complementary", { name: "Properties" });
    const slider = props.getByRole("slider", { name: /Thickness/ });
    await expect(slider).toBeVisible();
    const before = await rule.evaluate((el) => getComputedStyle(el).borderTopWidth);
    await slider.focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => rule.evaluate((el) => getComputedStyle(el).borderTopWidth)).not.toBe(before);
  });

  test("clicking a number shows its explanation bubble", async ({ page }) => {
    await openStudio(page);
    await dismissHints(page);
    const num = card(page).locator("td [data-x], td[data-x]").first();
    await num.click();
    const bubble = page.locator(".rcs-bubble").filter({ hasText: /./ }).first();
    await expect(bubble).toBeVisible();
    await expect(bubble).toContainText(/How|=|average|out of|%/i);
  });

  test("block toolbar moves a block; required blocks have no Hide", async ({ page }) => {
    await openStudio(page);
    await dismissHints(page);
    const blocks = card(page).locator("[data-block]");
    const ids = await blocks.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.block));
    const typeOf = async (i: number) => (await blocks.nth(i).getAttribute("aria-label")) || "";
    // The comments block (not required) can move up and be hidden.
    const comments = card(page).getByRole("region", { name: "Teacher comments" });
    await comments.hover();
    const bar = comments.getByRole("toolbar");
    await expect(bar).toBeVisible();
    const idx = ids.indexOf(await comments.getAttribute("data-block"));
    await bar.getByRole("button", { name: "Move up" }).click();
    await expect.poll(async () => (await blocks.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.block))).indexOf(ids[idx]!)).toBe(idx - 1);
    await expect(bar.getByRole("button", { name: "Hide" })).toBeVisible();
    // The QR verification block is required: no Hide button.
    const qr = card(page).getByRole("region", { name: "QR verification" });
    await qr.hover();
    await expect(qr.getByRole("toolbar")).toBeVisible();
    await expect(qr.getByRole("toolbar").getByRole("button", { name: "Hide" })).toHaveCount(0);
    // Hide the comments block; it leaves the card, and Undo brings it back.
    await comments.hover();
    await bar.getByRole("button", { name: "Hide" }).click();
    await expect(card(page).getByRole("region", { name: "Teacher comments" })).toHaveCount(0);
    await page.keyboard.press(`${MOD}+z`);
    await expect(card(page).getByRole("region", { name: "Teacher comments" })).toHaveCount(1);
    void typeOf;
  });

  test("double-clicking a block opens its settings", async ({ page }) => {
    await openStudio(page);
    await dismissHints(page);
    await card(page).getByRole("region", { name: "Grading scale" }).dblclick({ position: { x: 5, y: 5 } });
    const props = page.getByRole("complementary", { name: "Properties" });
    await expect(props.getByRole("heading", { name: /Grading scale/ })).toBeVisible();
  });
});


test.describe("Brand, images and QR", () => {
  test("a ready-made look applies to the card", async ({ page }) => {
    await openStudio(page);
    await page.getByRole("list", { name: "Steps" }).getByRole("button", { name: /Design$/ }).click();
    const crimson = page.getByRole("button", { name: "Crimson & gold" });
    await crimson.click();
    await expect(crimson).toHaveAttribute("aria-pressed", "true");
    // The card's accent (--navy) follows the preset.
    await expect.poll(() => card(page).evaluate((el) => getComputedStyle(el).getPropertyValue("--navy").trim().toUpperCase())).toBe("#9B1C1C");
    await expectToast(page, "Crimson & gold look");
  });

  test("uploading a school logo shows it on the card", async ({ page }) => {
    const mock = await openStudio(page);
    await page.getByRole("list", { name: "Steps" }).getByRole("button", { name: /Design$/ }).click();
    // A real PNG made by the browser (64 x 64, blue square).
    const png = await page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = 64;
      c.height = 64;
      const g = c.getContext("2d")!;
      g.fillStyle = "#1D4ED8";
      g.fillRect(0, 0, 64, 64);
      return c.toDataURL("image/png").split(",")[1];
    });
    const row = page.locator(".rcb-asset").filter({ hasText: "School logo" });
    const chooser = page.waitForEvent("filechooser");
    await row.getByRole("button", { name: /Upload/ }).click();
    await (await chooser).setFiles({ name: "hillside-logo.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
    await expect.poll(() => mock.calls.some((c) => c.method === "POST" && c.path.endsWith("/report-card-templates/assets"))).toBe(true);
    // The header now draws the uploaded image instead of the built-in crest.
    await expect(card(page).locator('[data-block] [data-asset] img, [data-block] img[src]').first()).toBeVisible();
    await expect(row.locator("img")).toBeVisible();
  });

  test("the QR code on the card decodes to the verification URL", async ({ page }) => {
    await openStudio(page);
    await page.addScriptTag({ path: JSQR_PATH });
    const qr = card(page).getByRole("region", { name: "QR verification" });
    const urlText = (await qr.locator(".ver-url").textContent())!.trim();
    const decoded = await qr.locator("svg").first().evaluate(async (svg) => {
      const xml = new XMLSerializer().serializeToString(svg);
      const img = new Image();
      img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(xml);
      await img.decode();
      const size = 400;
      const c = document.createElement("canvas");
      c.width = size;
      c.height = size;
      const g = c.getContext("2d")!;
      g.fillStyle = "#fff";
      g.fillRect(0, 0, size, size);
      g.drawImage(img, 20, 20, size - 40, size - 40);
      const data = g.getImageData(0, 0, size, size);
      const res = (window as unknown as { jsQR: (d: Uint8ClampedArray, w: number, h: number) => { data: string } | null }).jsQR(data.data, size, size);
      return res?.data ?? null;
    });
    expect(decoded).not.toBeNull();
    expect(decoded!.replace(/^https?:\/\//, "")).toBe(urlText);
    expect(decoded).toMatch(/HLS-2025-Y-0001\?v=1/);
  });
});

test.describe("Preview, full screen and phone", () => {
  test("preview mode hides the editing chrome", async ({ page }) => {
    await openStudio(page);
    await dismissHints(page);
    const comments = card(page).getByRole("region", { name: "Teacher comments" });
    await comments.hover();
    await expect(comments.getByRole("toolbar")).toBeVisible();
    await page.getByRole("toolbar", { name: "Live card" }).getByRole("button", { name: "Preview", exact: true }).click();
    await expect(page.getByRole("toolbar", { name: "Live card" }).getByRole("button", { name: "Preview", exact: true })).toHaveAttribute("aria-pressed", "true");
    await comments.hover();
    await expect(card(page).locator(".btool")).toHaveCount(0);
    await expect(card(page).locator("button.ins")).toHaveCount(0);
    // Clicking a text does not open the editor in preview.
    await card(page).locator('[data-edit$=":annual"]').first().click();
    await expect(page.getByRole("textbox", { name: "Edit text on the card" })).toHaveCount(0);
    // V switches back to edit.
    await page.locator("body").press("v");
    await expect(page.getByRole("toolbar", { name: "Live card" }).getByRole("button", { name: "Edit" })).toHaveAttribute("aria-pressed", "true");
  });

  test("full screen opens with F, steps learners, shows the class pack and closes with Esc", async ({ page }) => {
    await openStudio(page);
    await dismissHints(page);
    await page.locator("body").press("f");
    const fs = page.getByRole("dialog", { name: /full screen|preview/i });
    await expect(fs).toBeVisible();
    await expect(fs.locator(".rc-card")).toHaveCount(1);
    await expect(fs.getByText("Amani Keza", { exact: false }).first()).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await expect(fs.getByText("2 of 8")).toBeVisible();
    // Class pack: every learner's card.
    await fs.getByRole("checkbox", { name: "Class pack" }).check();
    await expect(fs.getByText("All 8 learners", { exact: false })).toBeVisible();
    await expect(fs.locator(".rcs-fs-item, [data-card-page]").first()).toBeVisible();
    await expect.poll(async () => fs.locator(".rcs-fs-body .rcs-fs-item").count()).toBe(8);
    // Lazy pages draw as they scroll in: End jumps to the last card.
    await fs.locator(".rcs-fs-body").focus().catch(() => undefined);
    await page.keyboard.press("End");
    await expect(fs.locator(".rcs6-fs-count")).toHaveText(/8 of 8/);
    await expect.poll(async () => fs.locator(".rc-card").count(), { timeout: 15_000 }).toBeGreaterThanOrEqual(2);
    await page.keyboard.press("Escape");
    await expect(fs).toHaveCount(0);
  });

  test("the full screen button opens it too and its Close button closes it", async ({ page }) => {
    await openStudio(page);
    await page.getByRole("button", { name: "Full screen preview" }).click();
    const fs = page.getByRole("dialog", { name: /full screen|preview/i });
    await expect(fs).toBeVisible();
    await page.keyboard.press("p");
    await expect(fs.locator(".rcs-phone")).toBeVisible();
    await fs.getByRole("button", { name: "Close full screen preview" }).click();
    await expect(fs).toHaveCount(0);
  });

  test("phone view shows the phone card", async ({ page }) => {
    await openStudio(page);
    await page.getByRole("toolbar", { name: "Live card" }).getByRole("button", { name: "Phone" }).click();
    await expect(page.locator(".rcs-stage .rcs-phone")).toBeVisible();
    await expect(page.locator(".rcs-stage .rcs-phone")).toContainText("Amani");
    await page.getByRole("toolbar", { name: "Live card" }).getByRole("button", { name: "Print" }).click();
    await expect(card(page)).toBeVisible();
  });
});

test.describe("Publishing and saving", () => {
  test("publish dialog lists blockers, then publishes with a success toast and the status flips", async ({ page }) => {
    const templates = defaultTemplates();
    templates[0].bindings = [{ id: 9, template_id: 11, scope: "tenant", scope_id: null, card_kind: "any" }];
    const mock = await openStudio(page, 11, {
      templates,
      publishBlockers: [{ path: "layout.blocks", code: "V7", message: "The QR verification block is missing.", severity: "blocker" }],
    });
    await page.getByRole("banner").getByRole("button", { name: "Publish", exact: true }).click();
    const dlg = page.getByRole("dialog", { name: /^Publish Hillside termly card v1/ });
    await expect(dlg).toBeVisible();
    await expect(dlg.getByText("1 problem to fix before publishing")).toBeVisible();
    await expect(dlg.getByText("The QR verification block is missing.")).toBeVisible();
    await expect(dlg.getByRole("button", { name: "Publish v1" })).toBeDisabled();
    await dlg.getByRole("button", { name: "Cancel" }).click();
    await expect(dlg).toHaveCount(0);

    // Blockers fixed on the server side: publish goes through.
    mock.opts.publishBlockers = null;
    await page.getByRole("banner").getByRole("button", { name: "Publish", exact: true }).click();
    await expect(dlg).toBeVisible();
    await expect(dlg.getByRole("button", { name: "Publish v1" })).toBeEnabled({ timeout: 15_000 });
    await dlg.getByRole("textbox").fill("First Hillside card");
    await dlg.getByRole("button", { name: "Publish v1" }).click();
    await expectToast(page, "Published v1. New drafts use it.");
    await expect(page.getByRole("banner").getByText("Live v1", { exact: false })).toBeVisible();
    expect(mock.calls.find((c) => c.path.endsWith("/publish"))?.body).toMatchObject({ note: "First Hillside card" });
  });

  test("a save conflict (409) opens the conflict dialog", async ({ page }) => {
    await openStudio(page, 11, { conflictNext: true });
    await dismissHints(page);
    await page.getByRole("button", { name: 'Add "landscape" to the description' }).click();
    await page.getByRole("button", { name: "Set it up for me" }).click();
    const dlg = page.getByRole("dialog", { name: /Someone else saved this draft/ });
    await expect(dlg).toBeVisible({ timeout: 15_000 });
    await expect(dlg.getByText(/Changed by Teta Ineza/)).toBeVisible();
    await expect(dlg.getByRole("button", { name: /Keep mine/ })).toBeVisible();
    await expect(dlg.getByRole("button", { name: /Use theirs/ })).toBeVisible();
    await expect(dlg.getByRole("button", { name: /Copy mine to a new draft/ })).toBeVisible();
    await dlg.getByRole("button", { name: /Use theirs/ }).click();
    await expect(dlg).toHaveCount(0);
    await expect(card(page)).toHaveClass(/portrait/);
  });

  test("offline: the banner shows, edits wait, then sync when back online", async ({ page, context }) => {
    const mock = await openStudio(page);
    await dismissHints(page);
    mock.networkDown = true;
    await context.setOffline(true);
    await expect(page.getByText("Offline: your changes are kept on this device")).toBeVisible();
    const before = mock.saves();
    await page.getByRole("button", { name: 'Add "landscape" to the description' }).click();
    await page.getByRole("button", { name: "Set it up for me" }).click();
    await page.waitForTimeout(1500);
    expect(mock.saves()).toBe(before);
    mock.networkDown = false;
    await context.setOffline(false);
    await expect(page.getByText("Offline: your changes are kept on this device")).toHaveCount(0);
    await expect.poll(() => mock.saves(), { timeout: 20_000 }).toBeGreaterThan(before);
    await expectToast(page, "Offline changes saved");
    expect(JSON.stringify(mock.templates.get(11)!.draft)).toContain('"orientation":"landscape"');
  });
});

test.describe("Viewer (REPORT_CARDS_APPROVE only)", () => {
  test("sees the Studio read-only", async ({ page }) => {
    const mock = await openStudio(page, 11, { role: "viewer" });
    await expect(page.getByText("You can look at this template but not change it.", { exact: false })).toBeVisible();
    await expect(page.getByRole("banner").getByRole("button", { name: "Publish", exact: true })).toBeDisabled();
    await expect(page.getByRole("textbox", { name: "Template name" })).not.toBeEditable();
    // No block toolbars, no inline editor.
    await card(page).getByRole("region", { name: "Teacher comments" }).hover();
    await expect(card(page).locator(".btool")).toHaveCount(0);
    await card(page).locator('[data-edit$=":annual"]').first().click();
    await expect(page.getByRole("textbox", { name: "Edit text on the card" })).toHaveCount(0);
    // Preset tiles are disabled; nothing is ever saved.
    await expect(page.getByRole("button", { name: /^TVET/ })).toBeDisabled();
    await page.keyboard.press(`${MOD}+z`);
    await page.waitForTimeout(1000);
    expect(mock.saves()).toBe(0);
    // No "you can't edit" toast on open (read-only from the start).
    await expect(toasts(page).filter({ hasText: /read.only|can't|cannot/i })).toHaveCount(0);
  });
});

test.describe("Starting cards", () => {
  async function openNewCard(page: import("@playwright/test").Page) {
    await page.goto("/taskmentor/report-cards/templates");
    await expect(page.getByRole("heading", { name: "Hillside termly card" })).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: /New card/ }).first().click();
    const dlg = page.getByRole("dialog");
    await expect(dlg.getByRole("heading", { name: "Choose a starting card" })).toBeVisible();
    await expect(dlg.getByText("Level 4 module card")).toBeVisible();
    return dlg;
  }
  const createBody = (mock: { calls: Array<{ method: string; path: string; body: unknown }> }) =>
    mock.calls.find((c) => c.method === "POST" && c.path === "/report-card-templates")?.body as { from?: string } | undefined;

  test("lists every school card, the shared library and blank; a blank card sends from blank", async ({ page }) => {
    const mock = await mockStudio(page);
    const dlg = await openNewCard(page);
    for (const t of defaultTemplates()) await expect(dlg.getByText(t.name, { exact: true })).toBeVisible();
    await expect(dlg.getByText("Shared by Lakeview College")).toBeVisible();
    await dlg.getByRole("button", { name: /Blank/i }).first().click();
    await dlg.getByRole("button", { name: /^Create/ }).click();
    await expect(page).toHaveURL(/\/report-cards\/templates\/\d+$/, { timeout: 20_000 });
    expect(createBody(mock)?.from).toBe("blank");
  });

  test("a library card with an example: uploads the reference, and the example sits above the view bar", async ({ page }) => {
    const mock = await mockStudio(page, { aiBuild: false });
    await page.goto("/taskmentor/report-cards/templates/13");
    await expect(card(page)).toBeVisible({ timeout: 30_000 });
    const example = await card(page).screenshot();
    const dlg = await openNewCard(page);
    await dlg.getByRole("button", { name: /Level 4 module card/ }).first().click();
    await dlg.locator('input[type="file"]').setInputFiles({ name: "current-card.png", mimeType: "image/png", buffer: example });
    await dlg.getByRole("button", { name: /^Create/ }).click();
    await expect(card(page)).toBeVisible({ timeout: 20_000 });
    expect(createBody(mock)?.from).toBe("library:1");
    await expect.poll(() => mock.calls.some((c) => c.method === "POST" && /\/reference$/.test(c.path))).toBe(true);
    await dismissHints(page);
    const cmp = page.getByRole("button", { name: /Hide the example|Show the example next to the card/ }).first();
    if ((await cmp.getAttribute("aria-pressed")) !== "true") await cmp.click();
    await expect(page.locator(".rcs6-ref")).toBeVisible();
    const panel = (await page.locator(".rcs6-ref").boundingBox())!;
    const bar = (await page.locator(".rcs-vtool").boundingBox())!;
    expect(panel.y + panel.height).toBeLessThanOrEqual(bar.y);
  });

  test("one click: the example builds the whole card with AI (stepper, then the Built panel with compare on)", async ({ page }) => {
    const mock = await mockStudio(page, { buildDelay: 1500 });
    await page.goto("/taskmentor/report-cards/templates/13");
    await expect(card(page)).toBeVisible({ timeout: 30_000 });
    const example = await card(page).screenshot();
    const dlg = await openNewCard(page);
    await dlg.locator('input[type="file"]').setInputFiles({ name: "current-card.png", mimeType: "image/png", buffer: example });
    const ai = dlg.getByRole("button", { name: /Build it from my example with AI/ });
    await expect(ai).toHaveAttribute("aria-pressed", "true");
    await dlg.getByRole("button", { name: /^Create/ }).click();
    // The stepper shows while the server builds.
    await expect(dlg.getByTestId("ai-build-progress")).toBeVisible();
    await expect(dlg.getByText("Reading your card")).toBeVisible();
    await expect(page).toHaveURL(/\/report-cards\/templates\/\d+$/, { timeout: 20_000 });
    await expect(card(page)).toBeVisible({ timeout: 20_000 });
    // Create, upload, then build, in that order.
    const order = mock.calls.filter((c) => c.method === "POST").map((c) => c.path.replace(/\/\d+/, "/:id"));
    expect(order.indexOf("/report-card-templates")).toBeLessThan(order.indexOf("/report-card-templates/:id/reference"));
    expect(order.indexOf("/report-card-templates/:id/reference")).toBeLessThan(order.indexOf("/report-card-templates/:id/reference/build"));
    await expectToast(page, /Card built from your example/);
    const panel = page.locator(".rcs-built");
    await expect(panel.getByText("Built from your example")).toBeVisible();
    await expect(panel.getByText("Landscape page")).toBeVisible();
    await expect(panel.getByText(/Upload the accreditation logo under Brand/)).toBeVisible();
    await expect(page.locator(".rcs6-ref")).toBeVisible();
    await dismissHints(page);
    await panel.getByRole("button", { name: "Dismiss" }).click();
    await expect(panel).toHaveCount(0);
  });

  test("AI build failure: toast with the reason, the Studio still opens with the example and Retry build", async ({ page }) => {
    const mock = await mockStudio(page, { buildFails: true });
    await page.goto("/taskmentor/report-cards/templates/13");
    await expect(card(page)).toBeVisible({ timeout: 30_000 });
    const example = await card(page).screenshot();
    const dlg = await openNewCard(page);
    await dlg.locator('input[type="file"]').setInputFiles({ name: "current-card.png", mimeType: "image/png", buffer: example });
    await dlg.getByRole("button", { name: /^Create/ }).click();
    await expect(page).toHaveURL(/\/report-cards\/templates\/\d+$/, { timeout: 20_000 });
    await expectToast(page, /AI couldn't build the card/);
    await expect(page.locator(".rcs-built.failed")).toBeVisible();
    await expect(page.locator(".rcs-built.failed").getByText(/Gemini/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Retry build" })).toBeVisible();
    await expect(page.locator(".rcs6-ref")).toBeVisible();
    // Retrying with a working provider builds the card.
    mock.opts.buildFails = false;
    await page.getByRole("button", { name: "Retry build" }).click();
    await expect(page.locator(".rcs-built").getByText("Built from your example")).toBeVisible({ timeout: 20_000 });
  });

  test("AI suggestions from the stored example apply the ticked changes", async ({ page }) => {
    const mock = await mockStudio(page);
    mock.templates.get(11)!.reference = { asset_id: 950, url: "http://localhost:5001/api/report-card-templates/assets/950?sig=x", mime: "image/png", name: "current-card.png" };
    await page.goto("/taskmentor/report-cards/templates/11");
    await expect(card(page)).toBeVisible({ timeout: 30_000 });
    await dismissHints(page);
    // With AI building on, the lighter "Only suggest a few settings (AI)" sits under "Build from my example (AI)".
    await expect(page.getByRole("button", { name: /Build from my example \(AI\)/ })).toBeVisible();
    const btn = page.getByRole("button", { name: /Suggest settings|suggest a few settings/ });
    expect((await btn.boundingBox())!.height).toBeLessThan(80);
    await btn.click();
    await expect(page.getByText("Use a dark blue accent")).toBeVisible();
    await page.getByRole("button", { name: /^Apply/ }).click();
    await expect(toasts(page).first()).toBeVisible();
  });
});
