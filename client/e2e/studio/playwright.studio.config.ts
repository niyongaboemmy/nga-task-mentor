/**
 * Playwright config for the Report Card Studio specs (e2e/studio). Same
 * dev-server base URL as the main config; one Chromium project at the
 * plan 8.1 reference size. Visual baselines live next to the specs in
 * __screenshots__ so later runs compare against them.
 *
 * Run (Vite dev server on 5174 first: `npx vite --port 5174`):
 *   npx playwright test -c e2e/studio/playwright.studio.config.ts
 *
 * When the browser build this Playwright version expects is not installed,
 * set PW_CHROMIUM_PATH to another Chromium (headless shell) binary.
 */
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { defineConfig, devices, chromium } from "@playwright/test";

function chromiumPath(): string | undefined {
  if (process.env.PW_CHROMIUM_PATH) return process.env.PW_CHROMIUM_PATH;
  try {
    if (existsSync(chromium.executablePath())) return undefined;
  } catch {
    /* fall through */
  }
  // Fall back to any installed headless shell build.
  const cache = join(homedir(), "Library", "Caches", "ms-playwright");
  try {
    const dirs = readdirSync(cache).filter((d) => d.startsWith("chromium_headless_shell-")).sort().reverse();
    for (const d of dirs) {
      const p = join(cache, d, "chrome-headless-shell-mac-arm64", "chrome-headless-shell");
      if (existsSync(p)) return p;
    }
  } catch {
    /* no cache */
  }
  return undefined;
}

const executablePath = chromiumPath();

export default defineConfig({
  testDir: ".",
  testMatch: /.*\.spec\.ts$/,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000, toHaveScreenshot: { maxDiffPixelRatio: 0.005, animations: "disabled", caret: "hide" } },
  snapshotPathTemplate: "{testDir}/__screenshots__/{testFilePath}/{arg}{ext}",
  reporter: [["list"]],
  outputDir: "../../test-results/studio",
  use: {
    baseURL: "http://localhost:5174/taskmentor",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    reducedMotion: "reduce",
  },
  projects: [
    {
      name: "studio-chromium",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
        launchOptions: executablePath ? { executablePath } : {},
      },
    },
  ],
});
