/**
 * E2E: the weight editor on the Report Card Studio canvas. Click a module's
 * weight on the card (a subject's name, when the card has no weight column),
 * try a value (the card recalculates), save it, undo it, cancel it.
 *
 * The API is fully mocked: the Studio's own mock (fixtures/studio/mockStudio)
 * plus a real preview class and the school's subject weights, both built from
 * the engine's invented sample classes. Nothing reaches a real server.
 * Screens are shot into $RC_SHOTS (default test-results/studio-weight-shots).
 *
 *   npx vite --port 5174   (the dev server, in another terminal)
 *   RC_SHOTS=/some/dir npx playwright test e2e/studio-weight-editor.spec.ts --project=chromium
 *   (RC_CHROME=/path/to/chrome-headless-shell uses that browser when the pinned build is not installed)
 */
import fs from "node:fs";
import { test, expect, type Locator, type Page, type Route } from "@playwright/test";
import { DATASETS, SCHOOL, clone } from "../src/vendor/report-card-engine";
import { mockStudio, type StudioMock, type StudioRole } from "./fixtures/studio/mockStudio";
import { CORS_HEADERS } from "./helpers/auth";

const SHOTS = process.env.RC_SHOTS || "test-results/studio-weight-shots";

if (process.env.RC_CHROME) test.use({ launchOptions: { executablePath: process.env.RC_CHROME } });

test.skip(({ browserName }) => browserName !== "chromium", "mocked sign-in runs on Chromium");
test.skip(() => test.info().project.name === "mobile", "the Studio canvas editor is a desktop screen");
test.beforeAll(() => fs.mkdirSync(SHOTS, { recursive: true }));
test.setTimeout(120_000);

const DESKTOP = { width: 1440, height: 900 };
const NARROW = { width: 1024, height: 768 };
const CLASS_ID = 5;
/** Template ids of the Studio mock: 11 = the plain termly card (no weight column), 12 = the TVET card. */
const TEMPLATE = { normal: 11, tvet: 12 } as const;
type Kind = keyof typeof TEMPLATE;
type Theme = "light" | "dark";

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", headers: CORS_HEADERS, body: JSON.stringify(body) });

interface WeightsMock {
  studio: StudioMock;
  /** Every weight save the page sent. */
  puts: Array<{ path: string; body: { weight: number | null } }>;
  /** Number of times the subjects and weights were loaded. */
  loads: () => number;
}

interface OpenOptions {
  theme?: Theme;
  size?: { width: number; height: number };
  role?: StudioRole;
  /** The server refuses every save with this message (403). */
  refuse?: string;
  /** No class has cards: the Studio shows its made-up sample. */
  noClass?: boolean;
}

/** Sign in, mock the API with a real preview class and open the template in the Studio. */
async function openStudio(page: Page, kind: Kind, o: OpenOptions = {}): Promise<WeightsMock> {
  await page.setViewportSize(o.size ?? DESKTOP);
  // The Studio follows the device's colour scheme (Auto) and keeps the app theme in step with it.
  await page.emulateMedia({ colorScheme: o.theme ?? "light" });
  await page.addInitScript((t) => {
    try {
      localStorage.setItem("theme", t);
    } catch {
      /* storage blocked */
    }
  }, o.theme ?? "light");
  const studio = await mockStudio(page, { role: o.role ?? "manager" });
  const tvet = kind === "tvet";
  const cohort = clone(DATASETS[tvet ? "tvet" : "primary"]);
  const subjects = cohort.subjects.map((s, i) => ({
    subject_id: 301 + i,
    name: s.name,
    code: s.code,
    category: null,
    weight: s.weight ?? (tvet ? 10 : 1),
    source: tvet ? "mis" : "default",
    mis_weight: tvet ? (s.weight ?? null) : null,
    override: null as number | null,
  }));
  const puts: WeightsMock["puts"] = [];
  let loads = 0;

  // Registered after the Studio mock, so these answer first.
  if (!o.noClass)
    await page.route(/\/api\/report-card-templates\/\d+\/sample/, (route) =>
      json(route, { class_group_id: CLASS_ID, term_number: null, cohort, classes: [{ class_group_id: CLASS_ID, class_name: cohort.class_name }], school: { ...SCHOOL } }),
    );
  await page.route(/\/api\/report-cards\/subject-weights/, (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace(/^\/api/, "");
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS_HEADERS });
    if (req.method() === "GET") {
      loads += 1;
      return json(route, {
        success: true,
        data: { builder: kind, class_group_id: CLASS_ID, class_name: cohort.class_name, default_weight: tvet ? 10 : 1, limits: tvet ? { min: 1, max: 1000, step: 1 } : { min: 0.01, max: 1000, step: 0.5 }, subjects },
      });
    }
    const body = req.postDataJSON() as { weight: number | null };
    puts.push({ path, body });
    if (o.refuse) return json(route, { success: false, message: o.refuse }, 403);
    const id = Number(path.match(/subject-weights\/(\d+)/)?.[1]);
    const s = subjects.find((x) => x.subject_id === id);
    if (!s) return json(route, { success: false, message: "That subject does not exist." }, 404);
    if (tvet) {
      s.weight = body.weight ?? 10;
      s.source = body.weight != null ? "mis" : "default";
      s.mis_weight = body.weight;
      return json(route, { success: true, data: { id, weight: s.weight, source: s.source, override_removed: null } });
    }
    s.weight = body.weight ?? 1;
    s.source = body.weight != null ? "school" : "default";
    s.override = body.weight;
    return json(route, { success: true, data: { subject_id: id, weight: s.weight } });
  });

  await page.goto(`/taskmentor/report-cards/templates/${TEMPLATE[kind]}`);
  await expect(page.locator(".rcs-stage .rc-card")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".rcs-stage [data-subject]").first()).toBeVisible();
  // The first-run hints sit above the card and would move it when closed later.
  const got = page.getByRole("button", { name: "Got it" });
  if (await got.isVisible().catch(() => false)) await got.click();
  await expect(page.locator("html")).toHaveClass(o.theme === "dark" ? /dark/ : /^(?!.*dark)/);
  return { studio, puts, loads: () => loads };
}

const stage = (page: Page) => page.locator(".rcs-stage");
const weightCell = (page: Page, code: string) => page.locator(`.rcs-stage [data-weight="${code}"]`);
const nameCell = (page: Page, code: string) => page.locator(`.rcs-stage [data-subject="${code}"]`);
const popover = (page: Page) => page.getByTestId("weight-popover");
const input = (page: Page) => page.getByTestId("weight-input");
const toast = (page: Page, text: string | RegExp) => page.locator(".Toastify__toast").filter({ hasText: text }).first();
const shot = async (page: Page, name: string) => {
  await page.waitForTimeout(250); // colour transitions of the chips
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
};
const box = async (l: Locator) => (await l.boundingBox())!;

/** A click in the very middle of a cell (within 4 px of an edge a click selects the table's lines instead). */
async function clickCentre(page: Page, cell: Locator) {
  await cell.scrollIntoViewIfNeeded();
  const b = await box(cell);
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
}

/** The editor sits right under (or above) its cell, wholly on screen, on top of everything. */
async function expectPlaced(page: Page, cell: Locator) {
  const pop = popover(page);
  await expect(pop).toBeVisible();
  await expect
    .poll(async () => {
      const [c, p] = [await box(cell), await box(pop)];
      const under = Math.abs(p.y - (c.y + c.height + 6));
      const over = Math.abs(p.y + p.height - (c.y - 6));
      return Math.min(under, over);
    })
    .toBeLessThan(1.5);
  const [c, p] = [await box(cell), await box(pop)];
  const vp = page.viewportSize()!;
  expect(p.x).toBeGreaterThanOrEqual(8 - 0.5);
  expect(p.y).toBeGreaterThanOrEqual(8 - 0.5);
  expect(p.x + p.width).toBeLessThanOrEqual(vp.width - 8 + 0.5);
  expect(p.y + p.height).toBeLessThanOrEqual(vp.height - 8 + 0.5);
  // Centred on the cell unless the screen's edge is in the way.
  const centred = Math.max(8, Math.min(c.x + c.width / 2 - p.width / 2, vp.width - p.width - 8));
  expect(Math.abs(p.x - centred)).toBeLessThan(1.5);
  // Nothing of the Studio's own chrome covers it (corners and middle).
  const covered = await pop.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const pts = [
      [r.left + 6, r.top + 6],
      [r.right - 6, r.top + 6],
      [r.left + 6, r.bottom - 6],
      [r.right - 6, r.bottom - 6],
      [r.left + r.width / 2, r.top + r.height / 2],
    ];
    return pts.filter(([x, y]) => !el.contains(document.elementFromPoint(x, y))).length;
  });
  expect(covered, "points of the editor under something else").toBe(0);
}

const focusState = (page: Page) =>
  input(page).evaluate((el) => {
    const i = el as HTMLInputElement;
    return { focused: document.activeElement === i, start: i.selectionStart, end: i.selectionEnd, value: i.value };
  });

/** Type digits one key at a time; after each the field holds exactly what was typed and still has the caret at its end. */
async function typeDigits(page: Page, digits: string) {
  await expect(input(page)).toBeFocused();
  let typed = "";
  for (const d of digits) {
    await page.keyboard.press(d);
    typed += d;
    await expect(input(page)).toHaveValue(typed);
    expect(await focusState(page)).toEqual({ focused: true, start: typed.length, end: typed.length, value: typed });
  }
}

const HOUSE_BANNED = /violet|purple|indigo|sky-|cyan|shadow|NGA MIS/;

// ─── TVET card: the weight column ─────────────────────────────────────────────

const VARIANTS: Array<{ name: string; theme: Theme; size: typeof DESKTOP }> = [
  { name: "desktop-light", theme: "light", size: DESKTOP },
  { name: "desktop-dark", theme: "dark", size: DESKTOP },
  { name: "narrow-light", theme: "light", size: NARROW },
];

test.describe("TVET card", () => {
  const CODE = "SWDBE302"; // Backend development, weight 80, subject 306
  const ID = 306;

  for (const v of VARIANTS) {
    test(`open, type, scroll, save and undo (${v.name})`, async ({ page }) => {
      const mock = await openStudio(page, "tvet", v);
      const cell = weightCell(page, CODE);
      await expect(cell).toHaveText("80");

      // 1. Hover: a pointer and a blue ring.
      await cell.scrollIntoViewIfNeeded();
      await cell.hover();
      const hover = await cell.evaluate((el) => {
        const cs = getComputedStyle(el);
        return { cursor: cs.cursor, outline: `${cs.outlineStyle} ${cs.outlineColor}` };
      });
      expect(hover).toEqual({ cursor: "pointer", outline: "solid rgb(37, 99, 235)" });
      await shot(page, `tvet-${v.name}-1-hover`);

      // 1. A click in its middle opens the editor next to it, the value selected.
      await clickCentre(page, cell);
      await expectPlaced(page, cell);
      expect(await focusState(page)).toEqual({ focused: true, start: 0, end: 2, value: "80" });
      await expect(popover(page)).toContainText("Backend development");
      await expect(popover(page).getByTestId("weight-source")).toHaveText("From Amashuri");
      expect(mock.loads()).toBe(1);
      await shot(page, `tvet-${v.name}-2-open`);

      // House rules on the editor itself: blue only, flat, round buttons, plain words.
      const looks = await popover(page).evaluate((el) => {
        const all = [el, ...el.querySelectorAll<HTMLElement>("*")];
        return {
          classes: all.map((x) => x.getAttribute("class") || "").join(" "),
          shadows: all.filter((x) => getComputedStyle(x).boxShadow !== "none" && !x.matches(":focus-visible")).length,
          squareButtons: [...el.querySelectorAll("button")].filter((b) => parseFloat(getComputedStyle(b).borderTopLeftRadius) < 16).length,
          text: el.textContent || "",
        };
      });
      expect(looks.classes).not.toMatch(HOUSE_BANNED);
      expect(looks.text).not.toMatch(/NGA MIS/);
      expect(looks.shadows).toBe(0);
      expect(looks.squareButtons).toBe(0);

      // 2. Typing: the card follows, the field keeps the focus and the caret, the editor stays by its cell.
      const totalsRow = stage(page).locator("tr", { hasText: "TOTALS" }).first();
      const totalsBefore = await totalsRow.innerText();
      const rowBefore = await page.locator(`.rcs-stage tr:has([data-weight="${CODE}"])`).innerText();
      await typeDigits(page, "125");
      await expect(cell).toHaveText("125");
      await expect.poll(() => totalsRow.innerText()).not.toBe(totalsBefore);
      expect(await page.locator(`.rcs-stage tr:has([data-weight="${CODE}"])`).innerText()).not.toBe(rowBefore);
      await expect(popover(page).getByTestId("weight-preview")).toContainText("Overall percentage with this weight");
      await expectPlaced(page, cell);
      expect((await focusState(page)).focused).toBe(true);
      // The open cell keeps its ring while the pointer is elsewhere.
      await page.mouse.move(5, 5);
      await expect(cell).toHaveClass(/wt-open/);
      await shot(page, `tvet-${v.name}-3-typed`);

      // 2. Scrolling the canvas: the editor follows its cell.
      const scroller = page.locator(".rcs-cscroll");
      const y0 = (await box(cell)).y;
      await scroller.evaluate((el) => el.scrollBy(0, el.scrollTop > 60 ? -60 : 60));
      await expect.poll(async () => Math.round((await box(cell)).y - y0)).not.toBe(0);
      await expectPlaced(page, cell);
      expect((await focusState(page)).focused).toBe(true);
      await shot(page, `tvet-${v.name}-4-scrolled`);

      // 3. Save: one PUT to the module endpoint, a toast with Undo, the cell keeps the value.
      await popover(page).getByTestId("weight-save").click();
      await expect(popover(page)).toBeHidden();
      await expect.poll(() => mock.puts.length).toBe(1);
      expect(mock.puts[0]).toEqual({ path: `/report-cards/subject-weights/${ID}/module`, body: { weight: 125 } });
      const saved = toast(page, "SWDBE302: weight 125 saved in Amashuri.");
      await expect(saved).toBeVisible();
      await expect(cell).toHaveText("125");
      await shot(page, `tvet-${v.name}-5-saved`);

      // 3. Undo: a second PUT with the weight it had.
      await saved.getByRole("button", { name: "Undo" }).click();
      await expect.poll(() => mock.puts.length).toBe(2);
      expect(mock.puts[1]).toEqual({ path: `/report-cards/subject-weights/${ID}/module`, body: { weight: 80 } });
      await expect(toast(page, "SWDBE302: weight back to 80.")).toBeVisible();
      await expect(cell).toHaveText("80");
      await expect.poll(() => totalsRow.innerText()).toBe(totalsBefore);

      // Opening again shows the saved state without loading the list again
      // (once the toasts, which can lie over the card on a narrow screen, are gone).
      // Removed rather than waited for: a toast's timer pauses while the window is not focused.
      await page.mouse.move(5, 5);
      await page.evaluate(() => document.querySelectorAll(".Toastify__toast").forEach((t) => t.remove()));
      await clickCentre(page, cell);
      await expect(input(page)).toHaveValue("80");
      expect(mock.loads()).toBe(1);
    });
  }

  test("Cancel, Escape and a click elsewhere put the card back and save nothing", async ({ page }) => {
    const mock = await openStudio(page, "tvet");
    const cell = weightCell(page, CODE);
    const totalsRow = stage(page).locator("tr", { hasText: "TOTALS" }).first();
    const totalsBefore = await totalsRow.innerText();
    const tryValue = async () => {
      await clickCentre(page, cell);
      await expect(input(page)).toBeFocused();
      await typeDigits(page, "200");
      await expect(cell).toHaveText("200");
    };
    const expectBack = async () => {
      await expect(popover(page)).toBeHidden();
      await expect(cell).toHaveText("80");
      await expect.poll(() => totalsRow.innerText()).toBe(totalsBefore);
      await expect(cell).not.toHaveClass(/wt-open/);
    };

    await tryValue();
    await popover(page).getByTestId("weight-cancel").click();
    await expectBack();

    // Escape closes only the editor: the Studio stays in Edit, on the same step, and keeps its selection.
    const tableBlock = page.locator(".rcs-stage [data-block]:has(table.res)");
    await nameCell(page, CODE).click();
    await expect(tableBlock).toHaveClass(/sel/);
    await tryValue();
    await expect(tableBlock).toHaveClass(/sel/);
    const step = page.getByRole("list", { name: "Steps" }).locator('[aria-current="step"]');
    const stepBefore = await step.getAttribute("title");
    await page.keyboard.press("Escape");
    await expectBack();
    await expect(tableBlock).toHaveClass(/sel/);
    await expect(step).toHaveAttribute("title", stepBefore!);
    await expect(page.getByRole("button", { name: "Edit", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page).toHaveURL(/\/report-cards\/templates\/12$/);

    // A click on another part of the Studio.
    await tryValue();
    await page.getByRole("complementary", { name: "Steps" }).getByRole("heading").first().click();
    await expectBack();

    // A click on another module's weight moves the editor there; the first goes back.
    await tryValue();
    // (the row below: the editor sits above its cell and covers the rows over it)
    const other = weightCell(page, "SWDDB302");
    await clickCentre(page, other);
    await expect(cell).toHaveText("80");
    await expect(popover(page)).toContainText("Database design");
    await expect(input(page)).toHaveValue("70");
    await expect(other).toHaveText("70");
    expect(await focusState(page)).toEqual({ focused: true, start: 0, end: 2, value: "70" });
    await expectPlaced(page, other);
    await page.keyboard.press("Escape");
    await expect(popover(page)).toBeHidden();

    // A click on the open cell itself starts again from the saved weight.
    await tryValue();
    await clickCentre(page, cell);
    await expect(input(page)).toHaveValue("80");
    await expect(cell).toHaveText("80");
    expect(await focusState(page)).toEqual({ focused: true, start: 0, end: 2, value: "80" });
    await page.keyboard.press("Escape");
    await expectBack();

    // A weight the server would refuse is said in words and can't be saved.
    await clickCentre(page, cell);
    await typeDigits(page, "0");
    await expect(popover(page).getByTestId("weight-problem")).toHaveText("The weight must be from 1 to 1000.");
    await expect(popover(page).getByTestId("weight-save")).toBeDisabled();
    await expect(cell).toHaveText("80");
    await page.keyboard.press("Enter");
    await expect(popover(page)).toBeVisible();
    await shot(page, "tvet-desktop-light-6-problem");
    await page.keyboard.press("Escape");
    await expectBack();

    expect(mock.puts).toEqual([]);
  });

  test("Enter saves; a refusal says why and puts the card back", async ({ page }) => {
    const mock = await openStudio(page, "tvet", { refuse: "Only the school's academic office can change module weights." });
    const cell = weightCell(page, CODE);
    const totalsRow = stage(page).locator("tr", { hasText: "TOTALS" }).first();
    const totalsBefore = await totalsRow.innerText();
    await clickCentre(page, cell);
    await typeDigits(page, "90");
    await page.keyboard.press("Enter");
    await expect.poll(() => mock.puts.length).toBe(1);
    await expect(toast(page, "Only the school's academic office can change module weights.")).toBeVisible();
    await expect(popover(page)).toBeHidden();
    await expect(cell).toHaveText("80");
    await expect.poll(() => totalsRow.innerText()).toBe(totalsBefore);
    await shot(page, "tvet-desktop-light-7-refused");
  });

  test("the rest of the results table still works", async ({ page }) => {
    await openStudio(page, "tvet");
    const props = page.getByRole("complementary", { name: "Properties" });
    const tableBlock = page.locator(".rcs-stage [data-block]:has(table.res)");
    const cell = weightCell(page, "GENAM302");

    // A click on a plain number selects it and explains it; the weight editor stays shut.
    await page.locator('.rcs-stage tr:has([data-weight="GENAM302"]) td[data-col="annual:1"]').click();
    await expect(popover(page)).toBeHidden();
    await expect(page.locator(".rcs-bubble, .rcs-explain").first()).toBeVisible();
    await page.keyboard.press("Escape");

    // A subject's name on a card with a weight column selects the block, as before.
    await nameCell(page, "GENAM302").click();
    await expect(popover(page)).toBeHidden();
    await expect(tableBlock).toHaveClass(/sel/);

    // A column heading opens that column's settings (the weight column's too).
    const wHead = page.locator('.rcs-stage th[data-col="leading:0"]');
    const hb = await box(wHead);
    await page.mouse.click(hb.x + hb.width / 2, hb.y + hb.height - 7);
    await expect(popover(page)).toBeHidden();
    await expect(props).not.toContainText("Nothing selected");
    const afterColumn = await props.innerText();

    // 8. Within 4 px of a cell's edge the table's lines are selected, not the weight.
    const b = await box(cell);
    await page.mouse.click(b.x + 1, b.y + b.height / 2);
    await expect(popover(page)).toBeHidden();
    await expect.poll(() => props.innerText()).not.toBe(afterColumn);
    await expect(props).toContainText(/line/i);

    // Inline text editing of a heading label.
    await page.locator('.rcs-stage [data-edit="labels.subjects"]').click();
    await expect(popover(page)).toBeHidden();
    const inline = page.getByRole("textbox", { name: "Edit text on the card" });
    await expect(inline).toBeFocused();
    await expect(inline).toHaveValue("MODULES");
    await page.keyboard.press("Escape");

    // A double click on a number still opens the block's settings.
    const num = page.locator('.rcs-stage tr:has([data-weight="GENAM302"]) td[data-col="annual:0"]');
    await num.dblclick();
    await expect(popover(page)).toBeHidden();
    await expect(tableBlock).toHaveClass(/sel/);

    // 8. And the middle of the weight cell opens the editor every time.
    for (const code of ["CCMEN302", "GENAP302", "SWDNF302"]) {
      await clickCentre(page, weightCell(page, code));
      await expect(popover(page)).toBeVisible();
      await expectPlaced(page, weightCell(page, code));
      await page.keyboard.press("Escape");
      await expect(popover(page)).toBeHidden();
    }
  });

  test("Preview mode and a viewer: weights are not clickable", async ({ page }) => {
    const mock = await openStudio(page, "tvet");
    const cell = weightCell(page, CODE);
    await page.getByRole("button", { name: "Preview", exact: true }).click();
    await cell.hover();
    expect(await cell.evaluate((el) => getComputedStyle(el).cursor)).not.toBe("pointer");
    expect(await cell.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("none");
    await clickCentre(page, cell);
    await expect(popover(page)).toBeHidden();
    expect(mock.loads()).toBe(0);
    await shot(page, "tvet-desktop-light-8-preview");

    // Going to Preview with the editor open closes it and puts the card back.
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await clickCentre(page, cell);
    await typeDigits(page, "300");
    await expect(cell).toHaveText("300");
    await page.getByRole("button", { name: "Preview", exact: true }).click();
    await expect(popover(page)).toBeHidden();
    await expect(cell).toHaveText("80");
    expect(mock.puts).toEqual([]);
  });

  test("a viewer (read only) gets no editor", async ({ page }) => {
    const mock = await openStudio(page, "tvet", { role: "viewer" });
    const cell = weightCell(page, CODE);
    await cell.hover();
    expect(await cell.evaluate((el) => getComputedStyle(el).cursor)).not.toBe("pointer");
    await clickCentre(page, cell);
    await expect(popover(page)).toBeHidden();
    expect(mock.loads()).toBe(0);
  });

  test("the made-up sample (no class yet) only says to pick a class", async ({ page }) => {
    const mock = await openStudio(page, "tvet", { noClass: true });
    await clickCentre(page, weightCell(page, CODE));
    await expect(toast(page, "Pick a preview class to change a weight. This sample is made up.")).toBeVisible();
    await expect(popover(page)).toBeHidden();
    expect(mock.loads()).toBe(0);
  });
});

// ─── Plain termly card: no weight column, the subject's name opens the editor ──

test.describe("Normal card", () => {
  const CODE = "MAT"; // Mathematics, subject 305
  const ID = 305;

  for (const theme of ["light", "dark"] as const) {
    test(`a subject's name opens the editor; saving uses the school's own weight (${theme})`, async ({ page }) => {
      const mock = await openStudio(page, "normal", { theme });
      await expect(page.locator(".rcs-stage [data-weight]")).toHaveCount(0);
      const cell = nameCell(page, CODE);
      await cell.scrollIntoViewIfNeeded();
      await cell.hover();
      expect(await cell.evaluate((el) => getComputedStyle(el).cursor)).toBe("pointer");
      await shot(page, `normal-${theme}-1-hover`);

      await clickCentre(page, cell);
      await expectPlaced(page, cell);
      expect(await focusState(page)).toEqual({ focused: true, start: 0, end: 1, value: "1" });
      await expect(popover(page).getByTestId("weight-source")).toHaveText("Default");
      await expect(popover(page)).toContainText("Weight in the overall average");
      await expect(popover(page).getByTestId("weight-reset")).toBeDisabled();

      await typeDigits(page, "3");
      const preview = popover(page).getByTestId("weight-preview");
      await expect(preview).toContainText(/Overall average with this weight: [\d.]+% \(was [\d.]+%\)/);
      const now = (await preview.innerText()).match(/weight: ([\d.]+)%/)![1];
      await expectPlaced(page, cell);
      await shot(page, `normal-${theme}-2-typed`);

      await popover(page).getByTestId("weight-save").click();
      await expect.poll(() => mock.puts.length).toBe(1);
      expect(mock.puts[0]).toEqual({ path: `/report-cards/subject-weights/${ID}`, body: { weight: 3 } });
      const saved = toast(page, "MAT: weight 3 saved.");
      await expect(saved).toBeVisible();
      await shot(page, `normal-${theme}-3-saved`);

      // Open again: the saved weight, now the school's own, and the same overall figure with "no change".
      await clickCentre(page, cell);
      await expect(input(page)).toHaveValue("3");
      await expect(popover(page).getByTestId("weight-source")).toHaveText("Set by your school");
      await expect(popover(page).getByTestId("weight-preview")).toContainText(`${now}% (no change)`);
      await expect(popover(page).getByTestId("weight-save")).toBeDisabled();

      // Reset to default: the plain endpoint with null.
      await popover(page).getByTestId("weight-reset").click();
      await expect.poll(() => mock.puts.length).toBe(2);
      expect(mock.puts[1]).toEqual({ path: `/report-cards/subject-weights/${ID}`, body: { weight: null } });
      await expect(toast(page, "MAT: back to the default weight (1).")).toBeVisible();
    });
  }
});
