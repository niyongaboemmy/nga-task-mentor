/**
 * Shared steps for the Report Card Studio specs.
 */
import { expect, type Page, type Locator } from "@playwright/test";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { mockStudio, type StudioMock, type StudioMockOptions } from "../fixtures/studio/mockStudio";

export const IS_MAC = process.platform === "darwin";
export const MOD = IS_MAC ? "Meta" : "Control";

/** Open a template in the Studio and wait until the card is drawn. */
export async function openStudio(page: Page, id = 11, options: StudioMockOptions = {}): Promise<StudioMock> {
  const mock = await mockStudio(page, options);
  await page.goto(`/taskmentor/report-cards/templates/${id}`);
  await expect(card(page)).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('main[aria-label="Live card"] [data-block]').first()).toBeVisible();
  return mock;
}

/** The live card element (the paper) on the canvas. */
export function card(page: Page): Locator {
  return page.locator(".rcs-stage .rc-card");
}

/** The Studio toasts (react-toastify, container "rc-studio"). */
export function toasts(page: Page): Locator {
  return page.locator(".Toastify__toast");
}

export async function expectToast(page: Page, text: string | RegExp) {
  await expect(toasts(page).filter({ hasText: text }).first()).toBeVisible();
}

/** Close the first-run "Got it" hints so they do not move the card. */
export async function dismissHints(page: Page) {
  const got = page.getByRole("button", { name: "Got it" });
  if (await got.isVisible().catch(() => false)) await got.click();
}

export const SCRATCH = "/private/tmp/claude-501/-Users-m2pro-dev-projects-nga-mis-full/3e0f7dad-547b-4c76-93a5-f20ac7851142/scratchpad";

/** Set the app theme the way the app does (ThemeContext reads localStorage "theme"). */
export async function setAppTheme(page: Page, theme: "light" | "dark") {
  await page.addInitScript((t) => {
    try {
      localStorage.setItem("theme", t);
    } catch {
      /* blocked */
    }
  }, theme);
}

/** jsQR's browser build, injected with page.addScriptTag to decode rendered QR codes. */
export const JSQR_PATH = resolve(dirname(fileURLToPath(import.meta.url)), "../../node_modules/jsqr/dist/jsQR.js");
