/**
 * Accessibility and UI-rule checks without axe (plan 11.1 / section 8):
 * accessible names, dialog focus traps + Esc, visible focus, aria-busy on
 * loading regions, live announcements on selection, text-token contrast in
 * both themes, no off-palette colours or shadows, and rounded-full buttons.
 */
import { test, expect, type Page, type Locator } from "@playwright/test";
import { mockStudio } from "../fixtures/studio/mockStudio";
import { CLASS_GROUP_ID, mockDataEntry } from "../fixtures/studio/mockDataEntry";
import { card, dismissHints, openStudio } from "./helpers";

// ─── helpers ────────────────────────────────────────────────────────────────

const NAMED_ROLES = "button|link|textbox|checkbox|combobox|slider|spinbutton|switch|radio|searchbox|menuitem|tab|gridcell";

/** Lines of an aria snapshot whose interactive role has no accessible name. */
async function unnamed(scope: Locator): Promise<string[]> {
  const snap = await scope.ariaSnapshot();
  const re = new RegExp(`^\\s*- (${NAMED_ROLES})(\\s*\\[[^\\]]*\\])*\\s*(:.*)?$`);
  return snap.split("\n").filter((l) => re.test(l) && !/- (\w+) "/.test(l));
}

async function expectAllNamed(scope: Locator, where: string) {
  const bad = await unnamed(scope);
  expect(bad, `${where}: controls without an accessible name`).toEqual([]);
}

/** Tab `n` times and check focus never leaves `dialog`. */
async function expectFocusTrapped(page: Page, dialog: Locator, n = 25) {
  for (let i = 0; i < n; i++) {
    await page.keyboard.press(i % 7 === 6 ? "Shift+Tab" : "Tab");
    const inside = await dialog.evaluate((d) => d.contains(document.activeElement));
    expect(inside, `focus stays in the dialog (tab ${i + 1})`).toBe(true);
  }
}

// Colour maths (WCAG 2.x relative luminance).
type RGB = [number, number, number, number];
const parse = (c: string): RGB | null => {
  const m = c.match(/rgba?\(([^)]+)\)/);
  if (!m) return null;
  const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
  return [p[0], p[1], p[2], p[3] ?? 1];
};
const lum = ([r, g, b]: RGB) => {
  const f = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const over = (fg: RGB, bg: RGB): RGB => [fg[0] * fg[3] + bg[0] * (1 - fg[3]), fg[1] * fg[3] + bg[1] * (1 - fg[3]), fg[2] * fg[3] + bg[2] * (1 - fg[3]), 1];
const ratio = (a: RGB, b: RGB) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

/** Resolve Studio tokens to rgb() through a probe element inside .rcs-root. */
async function tokens(page: Page, names: string[]): Promise<Record<string, string>> {
  return page.evaluate((list) => {
    const root = document.querySelector(".rcs-root:not(.rcs-portal)")!;
    const probe = document.createElement("span");
    root.appendChild(probe);
    const out: Record<string, string> = {};
    for (const n of list) {
      probe.style.color = `var(--${n})`;
      out[n] = getComputedStyle(probe).color;
    }
    probe.remove();
    return out;
  }, names);
}

/**
 * Off-palette (violet / indigo / purple / sky / cyan) colours and shadows on
 * Studio chrome. The card paper (.rc-card) is exempt (school colours), as is
 * any colour that is nearly grey.
 */
async function paletteViolations(page: Page, rootSel: string): Promise<string[]> {
  return page.evaluate((sel) => {
    const out: string[] = [];
    const hsl = (c: string) => {
      const m = c.match(/rgba?\(([^)]+)\)/);
      if (!m) return null;
      const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
      if (a < 0.08) return null;
      const R = r / 255, G = g / 255, B = b / 255;
      const max = Math.max(R, G, B), min = Math.min(R, G, B);
      const l = (max + min) / 2;
      const d = max - min;
      if (d < 0.0001) return { h: 0, s: 0, l };
      const s = d / (1 - Math.abs(2 * l - 1));
      let h = max === R ? ((G - B) / d) % 6 : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
      h *= 60;
      if (h < 0) h += 360;
      return { h, s, l };
    };
    const off = (c: string) => {
      const v = hsl(c);
      if (!v || v.s < 0.3 || v.l > 0.97 || v.l < 0.04) return false;
      return (v.h >= 180 && v.h < 203) || (v.h > 233 && v.h < 330);
    };
    const roots = Array.from(document.querySelectorAll(sel));
    for (const root of roots)
      for (const el of Array.from(root.querySelectorAll<HTMLElement>("*"))) {
        if (el.closest(".rc-card, .rcs6-thumb, .rcs-phone .rcs-scroll, svg")) continue;
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        const cs = getComputedStyle(el);
        const name = `${el.tagName.toLowerCase()}.${String(el.className).split(" ").slice(0, 3).join(".")}`;
        if (cs.boxShadow && cs.boxShadow !== "none") out.push(`${name} box-shadow: ${cs.boxShadow}`);
        for (const prop of ["color", "backgroundColor", "borderTopColor", "outlineColor"] as const) {
          const v = cs[prop];
          if (prop === "borderTopColor" && cs.borderTopWidth === "0px") continue;
          if (prop === "outlineColor" && cs.outlineStyle === "none") continue;
          if (off(v)) out.push(`${name} ${prop}: ${v}`);
        }
      }
    return [...new Set(out)].slice(0, 40);
  }, rootSel);
}

/** Buttons whose corners are not fully rounded (radius < half the height). */
async function squareButtons(page: Page, rootSel: string, exempt: string): Promise<string[]> {
  return page.evaluate(
    ({ sel, ex }) => {
      const out: string[] = [];
      for (const root of Array.from(document.querySelectorAll(sel)))
        for (const el of Array.from(root.querySelectorAll<HTMLElement>('button, [role="button"], a.rcs-btn'))) {
          if (el.closest(".rc-card")) continue;
          if (ex && el.matches(ex)) continue;
          const r = el.getBoundingClientRect();
          if (!r.width || !r.height) continue;
          const cs = getComputedStyle(el);
          // A borderless, backgroundless text button has no visible shape to round.
          const shaped = cs.borderTopWidth !== "0px" || (cs.backgroundColor !== "rgba(0, 0, 0, 0)" && cs.backgroundColor !== "transparent");
          if (!shaped) continue;
          const rad = Math.min(...["borderTopLeftRadius", "borderTopRightRadius", "borderBottomLeftRadius", "borderBottomRightRadius"].map((k) => parseFloat(cs[k as "borderTopLeftRadius"]) || 0));
          if (rad + 0.5 < Math.min(r.height, r.width) / 2) out.push(`${el.tagName.toLowerCase()}.${String(el.className).split(" ").slice(0, 3).join(".")} "${(el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 30)}" h=${Math.round(r.height)} r=${rad}`);
        }
      return [...new Set(out)];
    },
    { sel: rootSel, ex: exempt },
  );
}

/**
 * Documented exemptions to the rounded-full rule:
 *  - picture tiles that carry a card thumbnail (preset tiles), like the manager's dashed "New card" tile
 *    (owner decision pending, see TESTING_HANDOVER / the open questions);
 *  - the manager's template cards (articles, not buttons).
 */
// Selectable cards (option tiles, starting cards) keep 14-18 px card corners by rule; they are not action buttons.
const RADIUS_EXEMPT = ".rcs-tile, .rcs-start, .rcs-tcard.new, [data-radius-exempt]";

// ─── tests ──────────────────────────────────────────────────────────────────

test.describe("Accessible names", () => {
  test("every control in the Studio has a name, on every step", async ({ page }) => {
    await openStudio(page);
    const steps = page.getByRole("list", { name: "Steps" });
    for (const s of ["Start", "Marks", "Design", "Publish"]) {
      await steps.getByRole("button", { name: new RegExp(`${s}$`) }).click();
      await page.waitForTimeout(300);
      await expectAllNamed(page.locator(".rcs-app"), `step ${s}`);
    }
  });

  test("templates manager, publish dialog, full screen and data grid controls have names", async ({ page }) => {
    await mockStudio(page);
    await page.goto("/taskmentor/report-cards/templates");
    await expect(page.getByRole("heading", { name: "Hillside termly card" })).toBeVisible({ timeout: 20_000 });
    await expectAllNamed(page.locator("main"), "manager");

    await page.goto("/taskmentor/report-cards/templates/11");
    await expect(card(page)).toBeVisible({ timeout: 20_000 });
    await page.getByRole("banner").getByRole("button", { name: "Publish", exact: true }).click();
    const dlg = page.getByRole("dialog", { name: /^Publish / });
    await expect(dlg).toBeVisible();
    await expectAllNamed(dlg, "publish dialog");
    await page.keyboard.press("Escape");

    await page.getByRole("button", { name: "Full screen preview" }).click();
    const fs = page.getByRole("dialog", { name: "Full screen preview" });
    await expect(fs).toBeVisible();
    await expectAllNamed(fs, "full screen");
  });

  test("data entry grid controls have names", async ({ page }) => {
    await mockDataEntry(page);
    await page.goto(`/taskmentor/report-cards/${CLASS_GROUP_ID}?term=Term%202&year=2025-2026&tab=data`);
    await expect(page.getByRole("grid")).toBeVisible({ timeout: 20_000 });
    await expectAllNamed(page.locator("main"), "data entry");
  });
});

test.describe("Dialogs and focus", () => {
  test("the publish dialog traps focus and closes with Esc, giving focus back", async ({ page }) => {
    await openStudio(page);
    const opener = page.getByRole("banner").getByRole("button", { name: "Publish", exact: true });
    await opener.click();
    const dlg = page.getByRole("dialog", { name: /^Publish / });
    await expect(dlg).toBeVisible();
    await expectFocusTrapped(page, dlg);
    await page.keyboard.press("Escape");
    await expect(dlg).toHaveCount(0);
    await expect(opener).toBeFocused();
  });

  test("full screen traps focus and closes with Esc", async ({ page }) => {
    await openStudio(page);
    await page.getByRole("button", { name: "Full screen preview" }).click();
    const fs = page.getByRole("dialog", { name: "Full screen preview" });
    await expect(fs).toBeVisible();
    await expectFocusTrapped(page, fs);
    await page.keyboard.press("Escape");
    await expect(fs).toHaveCount(0);
  });

  test("the command palette (⌘K) traps focus and closes with Esc", async ({ page }) => {
    await openStudio(page);
    await page.getByRole("button", { name: "Search actions" }).click();
    const pal = page.getByRole("dialog").filter({ has: page.getByRole("combobox").or(page.getByRole("textbox")) }).first();
    await expect(pal).toBeVisible();
    await expectFocusTrapped(page, pal, 12);
    await page.keyboard.press("Escape");
    await expect(pal).toHaveCount(0);
  });

  test("the conflict dialog traps focus", async ({ page }) => {
    await openStudio(page, 11, { conflictNext: true });
    await page.getByRole("button", { name: 'Add "landscape" to the description' }).click();
    await page.getByRole("button", { name: "Set it up for me" }).click();
    const dlg = page.getByRole("dialog", { name: /Someone else saved this draft/ });
    await expect(dlg).toBeVisible({ timeout: 15_000 });
    await expectFocusTrapped(page, dlg, 10);
  });

  test("keyboard focus is visible (2 px blue outline)", async ({ page }) => {
    await openStudio(page);
    await page.locator("body").click({ position: { x: 2, y: 2 } }).catch(() => undefined);
    const seen: string[] = [];
    for (let i = 0; i < 14; i++) {
      await page.keyboard.press("Tab");
      const f = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body || !el.closest(".rcs-root")) return null;
        const cs = getComputedStyle(el);
        return { name: el.getAttribute("aria-label") || el.textContent?.trim().slice(0, 24) || el.tagName, style: cs.outlineStyle, width: parseFloat(cs.outlineWidth), color: cs.outlineColor, visible: el.matches(":focus-visible") };
      });
      if (!f) continue;
      seen.push(f.name);
      expect(f.visible, `${f.name} matches :focus-visible`).toBe(true);
      expect(f.style, `${f.name} has an outline`).not.toBe("none");
      expect(f.width, `${f.name} outline width`).toBeGreaterThanOrEqual(2);
    }
    expect(seen.length).toBeGreaterThan(5);
  });
});

test.describe("Loading and announcements", () => {
  test("loading regions carry aria-busy (manager, Studio shell, data grid)", async ({ page }) => {
    await mockStudio(page, { delay: 1200 });
    await page.goto("/taskmentor/report-cards/templates");
    await expect(page.locator('[aria-busy="true"]').first()).toBeAttached();
    await expect(page.getByRole("heading", { name: "Hillside termly card" })).toBeVisible({ timeout: 20_000 });
    await page.goto("/taskmentor/report-cards/templates/11");
    await expect(page.locator('.rcs-root [aria-busy="true"]').first()).toBeAttached();
    await expect(card(page)).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.rcs-app [aria-busy="true"]')).toHaveCount(0);
  });

  test("selecting on the card is announced in a live region", async ({ page }) => {
    await openStudio(page);
    await dismissHints(page);
    const live = page.locator('[role="status"], [aria-live="polite"], [aria-live="assertive"]');
    const scale = card(page).getByRole("region", { name: "Grading scale" });
    await scale.hover();
    await scale.getByRole("toolbar").getByRole("button", { name: "Settings" }).click();
    await expect(live.filter({ hasText: "Grading scale selected" }).first()).toBeAttached();
    const rule = card(page).locator('.rl[data-line="title_rule"]').first();
    await rule.click();
    await expect(live.filter({ hasText: "Line under the title selected" }).first()).toBeAttached();
    await card(page).locator("th[data-col]").filter({ hasText: "Grade" }).first().click({ position: { x: 12, y: 10 } });
    await expect(live.filter({ hasText: "Column Grade selected" }).first()).toBeAttached();
  });
});

test.describe("Colour and shape rules", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`Studio text tokens reach 4.5:1 (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await openStudio(page);
      const t = await tokens(page, ["fg", "muted", "accent-text", "ok", "warn", "bad", "bg", "pane", "raised", "accent", "accent-fg", "accent-softer", "warn-soft", "sunk"]);
      const rgb = Object.fromEntries(Object.entries(t).map(([k, v]) => [k, parse(v)!])) as Record<string, RGB>;
      const fails: string[] = [];
      const check = (fg: string, bg: string, base = "pane") => {
        const b = over(rgb[bg], rgb[base]);
        const r = ratio(over(rgb[fg], b), b);
        if (r < 4.5) fails.push(`${fg} on ${bg}: ${r.toFixed(2)}`);
      };
      for (const fg of ["fg", "muted", "accent-text", "ok", "warn", "bad"]) for (const bg of ["bg", "pane", "raised"]) check(fg, bg);
      check("accent-fg", "accent"); // primary buttons
      check("accent-text", "accent-softer"); // selected tiles / notices
      check("warn", "warn-soft"); // warning notices
      check("fg", "sunk");
      expect(fails, "token pairs under 4.5:1").toEqual([]);
    });

    test(`no off-palette colours or shadows on Studio chrome (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await openStudio(page);
      const steps = page.getByRole("list", { name: "Steps" });
      const all: string[] = [];
      for (const s of ["Start", "Marks", "Design", "Publish"]) {
        await steps.getByRole("button", { name: new RegExp(`${s}$`) }).click();
        await page.waitForTimeout(250);
        all.push(...(await paletteViolations(page, ".rcs-root")));
      }
      // A toast (Design step: apply a ready-made look)...
      await steps.getByRole("button", { name: /Design$/ }).click();
      await page.getByRole("button", { name: "Forest" }).click();
      await expect(page.locator(".Toastify__toast").first()).toBeVisible();
      all.push(...(await paletteViolations(page, ".rcs-root, .Toastify")));
      // ...and a dialog.
      await page.getByRole("banner").getByRole("button", { name: "Publish", exact: true }).click();
      await expect(page.getByRole("dialog", { name: /^Publish / })).toBeVisible();
      all.push(...(await paletteViolations(page, ".rcs-root")));
      await page.keyboard.press("Escape");
      expect([...new Set(all)]).toEqual([]);
    });

    test(`every Studio button is rounded-full (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await openStudio(page);
      const steps = page.getByRole("list", { name: "Steps" });
      const all: string[] = [];
      for (const s of ["Start", "Marks", "Design", "Publish"]) {
        await steps.getByRole("button", { name: new RegExp(`${s}$`) }).click();
        await page.waitForTimeout(250);
        all.push(...(await squareButtons(page, ".rcs-root", RADIUS_EXEMPT)));
      }
      expect([...new Set(all)]).toEqual([]);
    });
  }

  test("templates manager buttons are rounded-full and flat", async ({ page }) => {
    await mockStudio(page);
    await page.goto("/taskmentor/report-cards/templates");
    await expect(page.getByRole("heading", { name: "Hillside termly card" })).toBeVisible({ timeout: 20_000 });
    expect(await squareButtons(page, "main", RADIUS_EXEMPT)).toEqual([]);
    expect(await paletteViolations(page, "main")).toEqual([]);
  });

  test("data entry buttons are rounded-full and flat", async ({ page }) => {
    await mockDataEntry(page);
    await page.goto(`/taskmentor/report-cards/${CLASS_GROUP_ID}?term=Term%202&year=2025-2026&tab=data`);
    await expect(page.getByRole("grid")).toBeVisible({ timeout: 20_000 });
    expect(await squareButtons(page, "main", RADIUS_EXEMPT)).toEqual([]);
    expect(await paletteViolations(page, "main")).toEqual([]);
  });
});
