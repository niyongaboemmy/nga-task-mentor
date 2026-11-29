/**
 * E2E: the workbench "Data to complete" tab (plan 11) with mocked APIs:
 * grid skeleton, keyboard entry, paste, missing filter, fill-in on the card
 * and the V23 gate refusing a submit with a banner of the missing items.
 */
import { test, expect, type Page } from "@playwright/test";
import { CLASS_GROUP_ID, mockDataEntry } from "../fixtures/studio/mockDataEntry";

const URL = `/taskmentor/report-cards/${CLASS_GROUP_ID}?term=Term%202&year=2025-2026`;

function grid(page: Page) {
  return page.getByRole("grid", { name: /Data to complete for Grade 1 A/ });
}

test.describe("Data to complete", () => {
  test("the grid loads behind a skeleton", async ({ page }) => {
    await mockDataEntry(page, { delay: 1000 });
    await page.goto(`${URL}&tab=data`);
    await expect(page.locator('[aria-busy="true"]').first()).toBeVisible();
    await expect(grid(page)).toBeVisible({ timeout: 15_000 });
    await expect(grid(page).getByRole("rowheader")).toHaveCount(8);
    await expect(page.getByText("3/8 learners ready · 38%")).toBeVisible();
  });

  test("keyboard entry: type to replace, Enter saves, arrows move", async ({ page }) => {
    const mock = await mockDataEntry(page);
    await page.goto(`${URL}&tab=data`);
    const cell = grid(page).getByRole("gridcell", { name: "Teta Ineza, Conduct: Missing" });
    await cell.click();
    await page.keyboard.type("35");
    await page.keyboard.press("Enter");
    await expect(grid(page).getByRole("gridcell", { name: "Teta Ineza, Conduct: 35" })).toBeVisible();
    await expect.poll(() => mock.patches.find((p) => p.cardId === 401)?.changes[0]).toMatchObject({ key: "conduct", value: 35 });
    // Enter saved and moved down a row (spreadsheet style); arrows move too, F2 edits.
    await expect(grid(page).getByRole("gridcell", { name: "Ganza Mugabo, Conduct: Missing" })).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowDown");
    await expect(grid(page).getByRole("gridcell", { name: "Keza Uwera, Conduct: 36" })).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("F2");
    await page.keyboard.type("30");
    await page.keyboard.press("Enter");
    await expect(grid(page).getByRole("gridcell", { name: "Ganza Mugabo, Conduct: 30" })).toBeVisible();
    // An out-of-range value is refused inline (0 to 40).
    await grid(page).getByRole("gridcell", { name: "Hirwa Nshuti, Conduct: Missing" }).click();
    await page.keyboard.type("90");
    await page.keyboard.press("Enter");
    // The value is kept on screen in red, not sent, and the cell's accessible name says why.
    const bad = grid(page).getByRole("gridcell", { name: /^Hirwa Nshuti, Conduct: 90\. / });
    await expect(bad).toHaveAttribute("aria-invalid", "true");
    await expect(bad).toHaveAccessibleName(/at most 40/i);
    expect(mock.patches.some((p) => p.cardId === 404)).toBe(false);
  });

  test("paste: a column of values opens the preview, then saves", async ({ page }) => {
    const mock = await mockDataEntry(page);
    await page.goto(`${URL}&tab=data`);
    await grid(page).getByRole("gridcell", { name: "Teta Ineza, Conduct: Missing" }).click();
    await page.keyboard.press("Escape");
    await grid(page).evaluate((el) => {
      const dt = new DataTransfer();
      dt.setData("text/plain", "31\n32");
      el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    });
    const dlg = page.getByRole("dialog", { name: /Paste 2 values\?/ });
    await expect(dlg).toBeVisible();
    await dlg.getByRole("button", { name: "Save 2 changes" }).click();
    await expect(grid(page).getByRole("gridcell", { name: "Teta Ineza, Conduct: 31" })).toBeVisible();
    await expect(grid(page).getByRole("gridcell", { name: "Ganza Mugabo, Conduct: 32" })).toBeVisible();
    expect(mock.patches.length).toBeGreaterThanOrEqual(2);
  });

  test("Missing only filter keeps the learners with missing items", async ({ page }) => {
    await mockDataEntry(page);
    await page.goto(`${URL}&tab=data`);
    await expect(grid(page).getByRole("rowheader")).toHaveCount(8);
    await page.getByRole("button", { name: "Missing only" }).click();
    await expect(page.getByRole("button", { name: "Missing only" })).toHaveAttribute("aria-pressed", "true");
    await expect(grid(page).getByRole("rowheader")).toHaveCount(5);
    await expect(grid(page).getByRole("rowheader", { name: /Amani Keza/ })).toHaveCount(0);
    // A banner link filters on one requirement.
    await page.getByRole("button", { name: "5 × Conduct →" }).click();
    await expect(grid(page).getByRole("columnheader", { name: /^Conduct \d+ missing/ })).toBeVisible();
    await expect(grid(page).getByRole("columnheader", { name: /^Class teacher's comment/ })).toHaveCount(0);
  });

  test("fill in on the card: the amber Add box saves the item", async ({ page }) => {
    const mock = await mockDataEntry(page);
    await page.goto(`${URL}&tab=data`);
    await page.getByRole("tab", { name: "On the card" }).click();
    // It opens on the first learner with missing items (Teta Ineza); with no real document the simple view is used.
    const sheet = page.getByRole("article", { name: "Fill in on the card" });
    await expect(sheet).toBeVisible();
    await expect(page.getByText("Couldn't load the real card. The simple view still works.")).toBeVisible();
    await expect(sheet.getByText("Teta Ineza")).toBeVisible();
    const add = sheet.getByRole("button", { name: "+ Add conduct" });
    await expect(add).toBeVisible();
    await add.click();
    const input = sheet.getByRole("spinbutton").or(sheet.getByRole("textbox")).first();
    await input.fill("33");
    await sheet.getByRole("button", { name: /^Save/ }).first().click();
    await expect.poll(() => mock.patches.some((p) => p.changes.some((c) => c.key === "conduct" && Number(c.value) === 33))).toBe(true);
    await expect(sheet.getByRole("button", { name: "+ Add conduct" })).toHaveCount(0);
  });

  test("submit refused: the banner lists what is missing and links to the grid", async ({ page }) => {
    const mock = await mockDataEntry(page);
    await page.goto(URL);
    const row = page.getByRole("row").filter({ hasText: "Teta Ineza" });
    await row.getByRole("checkbox", { name: "Select Teta Ineza" }).check();
    await page.getByRole("button", { name: "Mark reviewed (1)" }).click();
    await expect.poll(() => mock.transitions.length).toBe(1);
    await expect(page.locator(".Toastify__toast").filter({ hasText: "can't move on" }).first()).toBeVisible();
    const alert = page.getByRole("main").getByRole("alert").filter({ hasText: "required data is missing" });
    await expect(alert).toBeVisible();
    await alert.getByRole("button", { name: /Show what's missing/ }).click();
    await expect(grid(page)).toBeVisible();
    const banner = page.getByRole("alert").filter({ hasText: /can't|refused|missing/ }).first();
    await expect(banner).toContainText(/Class teacher's comment/);
    await expect(banner).toContainText(/Conduct/);
    await expect(page.getByRole("button", { name: "Missing only" })).toHaveAttribute("aria-pressed", "true");
  });
});
