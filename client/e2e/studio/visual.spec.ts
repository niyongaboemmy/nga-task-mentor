/**
 * Visual baselines: the Studio per preset (Normal, TVET, Cambridge) in light
 * and dark at 1440 x 900, plus the templates manager. The first run writes
 * the images to __screenshots__; later runs compare against them
 * (maxDiffPixelRatio 0.5 %, set in playwright.studio.config.ts).
 */
import { test, expect } from "@playwright/test";
import { mockStudio } from "../fixtures/studio/mockStudio";
import { dismissHints, openStudio, setAppTheme } from "./helpers";

const PRESETS: Array<[string, number]> = [
  ["normal", 11],
  ["tvet", 12],
  ["cambridge", 13],
];

// A fixed clock keeps relative times ("Saved · 9 d ago") the same on every run.
const FIXED_NOW = new Date("2026-11-29T09:00:00.000Z");

for (const scheme of ["light", "dark"] as const) {
  test.describe(`Visual · ${scheme}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.clock.setFixedTime(FIXED_NOW);
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      await page.setViewportSize({ width: 1440, height: 900 });
    });

    for (const [preset, id] of PRESETS) {
      test(`studio ${preset}`, async ({ page }) => {
        await openStudio(page, id);
        await dismissHints(page);
        await page.mouse.move(0, 0);
        await page.waitForTimeout(500);
        await expect(page).toHaveScreenshot(`studio-${preset}-${scheme}.png`, { fullPage: false });
      });
    }

    test("templates manager", async ({ page }) => {
      // The manager lives in the app layout, which follows the app's own theme switch (not the device).
      await setAppTheme(page, scheme);
      await mockStudio(page);
      await page.goto("/taskmentor/report-cards/templates");
      await expect(page.getByRole("heading", { name: "Hillside Cambridge card" })).toBeVisible({ timeout: 20_000 });
      await page.waitForTimeout(800); // thumbnails draw after first paint
      await expect(page.locator("main")).toHaveScreenshot(`manager-${scheme}.png`);
    });
  });
}
