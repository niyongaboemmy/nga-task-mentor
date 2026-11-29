/**
 * Responsive matrix (plan 8.1) in light and dark: the page never scrolls
 * (only panes do), the top bar is one row on desktop sizes, the canvas bar
 * is one row, the floating view bar fits, the card sits inside the canvas,
 * the properties pane becomes a drawer at <= 1240 px and the guide at
 * <= 860 px (with the guide bar on phones).
 */
import { test, expect, type Page } from "@playwright/test";
import { openStudio } from "./helpers";

const SIZES: Array<[number, number]> = [
  [1280, 720],
  [1366, 768],
  [1440, 900],
  [1536, 864],
  [1680, 1050],
  [1920, 1080],
  [2560, 1440],
  [1024, 768],
  [390, 844],
];

interface Layout {
  scrollW: number;
  scrollH: number;
  innerW: number;
  innerH: number;
  topRows: number;
  cbarRows: number;
  vtoolFits: boolean;
  vtoolInside: boolean;
  cardInside: boolean;
  inspVisible: boolean;
  railVisible: boolean;
  guidebarVisible: boolean;
  dark: boolean;
}

/** Number of distinct rows the visible children of `el` sit on. */
const ROWS_FN = `(el) => {
  if (!el) return 0;
  const tops = [];
  for (const c of Array.from(el.children)) {
    const r = c.getBoundingClientRect();
    if (!r.width || !r.height || getComputedStyle(c).display === "none" || getComputedStyle(c).position === "absolute") continue;
    const mid = r.top + r.height / 2;
    if (!tops.some((t) => Math.abs(t - mid) < r.height / 2)) tops.push(mid);
  }
  return tops.length;
}`;

async function layout(page: Page): Promise<Layout> {
  return page.evaluate((rowsSrc) => {
    // eslint-disable-next-line no-new-func
    const rows = new Function(`return ${rowsSrc}`)() as (el: Element | null) => number;
    const vis = (el: Element | null) => !!el && getComputedStyle(el).display !== "none" && (el as HTMLElement).getBoundingClientRect().width > 0;
    const de = document.documentElement;
    const vtool = document.querySelector<HTMLElement>(".rcs-vtool");
    const canvas = document.querySelector<HTMLElement>(".rcs-canvas");
    const stage = document.querySelector<HTMLElement>(".rcs-stage");
    const box = document.querySelector<HTMLElement>(".rcs-scalebox, .rcs-phone");
    const within = (a: DOMRect, b: DOMRect) => a.left >= b.left - 1 && a.right <= b.right + 1;
    return {
      scrollW: Math.max(de.scrollWidth, document.body.scrollWidth),
      scrollH: Math.max(de.scrollHeight, document.body.scrollHeight),
      innerW: window.innerWidth,
      innerH: window.innerHeight,
      topRows: rows(document.querySelector(".rcs-top")),
      cbarRows: rows(document.querySelector(".rcs-cbar")),
      vtoolFits: !!vtool && vtool.scrollWidth <= vtool.clientWidth + 1,
      vtoolInside: !!vtool && !!canvas && within(vtool.getBoundingClientRect(), canvas.getBoundingClientRect()),
      cardInside: !!box && !!stage && within(box.getBoundingClientRect(), stage.getBoundingClientRect()),
      inspVisible: vis(document.querySelector(".rcs-app > .rcs-insp")),
      railVisible: vis(document.querySelector(".rcs-app > .rcs-rail")),
      guidebarVisible: vis(document.querySelector(".rcs-guidebar")),
      dark: !!document.querySelector(".rcs-root.rcs-dark .rcs-app"),
    };
  }, ROWS_FN);
}

for (const scheme of ["light", "dark"] as const) {
  test.describe(`Responsive matrix · ${scheme}`, () => {
    for (const [w, h] of SIZES) {
      test(`${w}x${h}`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize({ width: w, height: h });
        await openStudio(page);
        await page.waitForTimeout(400); // fit + ResizeObserver settle
        const l = await layout(page);
        expect(l.dark, "Studio follows the device theme (Auto)").toBe(scheme === "dark");
        expect(l.scrollW, "no horizontal page scroll").toBeLessThanOrEqual(l.innerW);
        expect(l.scrollH, "no vertical page scroll").toBeLessThanOrEqual(l.innerH);
        if (w > 860) expect(l.topRows, "top bar is one row on desktop sizes").toBe(1);
        expect(l.cbarRows, "canvas bar is one row").toBe(1);
        expect(l.vtoolFits, "floating view bar fits without scrolling").toBe(true);
        expect(l.vtoolInside, "floating view bar sits inside the canvas").toBe(true);
        expect(l.cardInside, "the card fits inside the canvas width").toBe(true);
        if (w > 1240) {
          expect(l.inspVisible).toBe(true);
          expect(l.railVisible).toBe(true);
        } else if (w > 860) {
          // Properties become a drawer.
          expect(l.inspVisible).toBe(false);
          expect(l.railVisible).toBe(true);
          const open = page.getByRole("button", { name: "Open properties and suggestions" });
          await expect(open).toBeVisible();
          await open.click();
          const drawer = page.locator(".rcs-drawer").filter({ has: page.getByRole("complementary", { name: "Properties" }) }).or(page.getByRole("dialog", { name: /Properties/ }));
          await expect(drawer.first()).toBeVisible();
          await page.keyboard.press("Escape");
        } else {
          // Phones: guide and properties are drawers; the guide bar shows.
          expect(l.inspVisible).toBe(false);
          expect(l.railVisible).toBe(false);
          expect(l.guidebarVisible, "guide bar on phones").toBe(true);
          await page.getByRole("button", { name: "Open the guide" }).click();
          await expect(page.getByRole("complementary", { name: "Steps" }).or(page.getByRole("dialog", { name: /guide|Steps/i })).first()).toBeVisible();
          await page.keyboard.press("Escape");
        }
        // Still no page scroll after opening and closing a drawer.
        const after = await layout(page);
        expect(after.scrollW).toBeLessThanOrEqual(after.innerW);
        expect(after.scrollH).toBeLessThanOrEqual(after.innerH);
      });
    }
  });
}

test("the Studio theme switch turns the app dark on a light device and back", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await openStudio(page);
  const btn = page.getByRole("button", { name: /^Theme: / });
  await expect(btn).toHaveAccessibleName("Theme: Auto (click to change)");
  await btn.click(); // Light
  await expect(btn).toHaveAccessibleName("Theme: Light (click to change)");
  await btn.click(); // Dark
  await expect(btn).toHaveAccessibleName("Theme: Dark (click to change)");
  await expect(page.locator(".rcs-root.rcs-dark .rcs-app")).toBeVisible();
  await expect(page.locator("html")).toHaveClass(/dark/);
  const l = await layout(page);
  expect(l.scrollW).toBeLessThanOrEqual(l.innerW);
  expect(l.scrollH).toBeLessThanOrEqual(l.innerH);
  // The card stays light paper in a dark Studio.
  const paper = await page.locator(".rcs-stage .rc-card").evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(paper).toBe("rgb(255, 255, 255)");
  await btn.click(); // Auto again (device light)
  await expect(page.locator(".rcs-root.rcs-dark .rcs-app")).toHaveCount(0);
});
