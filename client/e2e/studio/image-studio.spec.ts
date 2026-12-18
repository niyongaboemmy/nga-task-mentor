/**
 * E2E: the Image Studio on a real canvas, in the report card settings and in
 * the Report Card Studio. The logo is a blue box in the middle of a mostly
 * empty picture: the case where a logo prints too small.
 */
import { deflateSync } from "node:zlib";
import { expect, test, type Page } from "@playwright/test";
import { CORS_HEADERS } from "../helpers/auth";
import { mockStudio } from "../fixtures/studio/mockStudio";
import { MOD, card, dismissHints, expectToast, openStudio, setAppTheme } from "./helpers";

const SHOTS = process.env.SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

function crc(buf: Buffer): number {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return ~c >>> 0;
}
/** w x h see-through PNG with a blue box. */
function png(w: number, h: number, box: [number, number, number, number]): Buffer {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  const [bx, by, bw, bh] = box;
  for (let y = by; y < by + bh; y++) for (let x = bx; x < bx + bw; x++) raw.set([37, 99, 235, 255], y * (w * 4 + 1) + 1 + x * 4);
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
const LOGO = png(600, 400, [200, 150, 200, 100]);

/** Width and height of the PNG inside a multipart body. */
function sentPng(body: Buffer): { w: number; h: number } | null {
  const i = body.indexOf(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  return i < 0 ? null : { w: body.readUInt32BE(i + 16), h: body.readUInt32BE(i + 20) };
}

interface Saved {
  saves: Buffer[];
  school: Buffer[];
}

async function mockSettings(page: Page): Promise<Saved> {
  await mockStudio(page);
  const sent: Saved = { saves: [], school: [] };
  const ok = (data: unknown) => ({ status: 200, contentType: "application/json", headers: CORS_HEADERS, body: JSON.stringify({ success: true, data }) });
  let logo = {
    source: "card",
    url: "/api/report-card-templates/assets/70?sig=x",
    logo_height: 64,
    logo_max_width: 200,
    etag: "e1",
    can_edit: true,
    school: { name: "Hillside Academy", logo_url: null, has_documents_logo: false, can_edit: true },
  };
  await page.route(/\/api\/report-card-templates\/assets\/\d+/, (r) => r.fulfill({ status: 200, contentType: "image/png", headers: CORS_HEADERS, body: LOGO }));
  await page.route(/\/api\/report-cards\/card-logo/, (r) => {
    const req = r.request();
    if (req.method() === "OPTIONS") return r.fulfill({ status: 204, headers: CORS_HEADERS });
    if (req.method() === "PUT") {
      const body = req.postDataBuffer() ?? Buffer.alloc(0);
      if (req.url().endsWith("/school")) sent.school.push(body);
      else {
        sent.saves.push(body);
        logo = { ...logo, etag: "e2", logo_height: Number(/name="logo_height"\r\n\r\n(\d+)/.exec(body.toString("latin1"))?.[1]), logo_max_width: Number(/name="logo_max_width"\r\n\r\n(\d+)/.exec(body.toString("latin1"))?.[1]) };
      }
    }
    return r.fulfill(ok(logo));
  });
  await page.route(/\/api\/report-cards\/scheme/, (r) =>
    r.fulfill(
      ok({
        scheme: {
          builder: "tvet", category_weights: { CW: 15, HW: 10, MD: 25, EOT: 50 }, pass_mark: 50, attributes: ["Punctuality", "Obedience", "Neatness"],
          subject_groups: [{ name: "Core modules", subject_ids: [11, 12] }, { name: "General modules", subject_ids: [] }],
          show_position: true, show_class_average: true, show_subject_teacher: false, head_title: "Principal", require_distinct_approver: false,
        },
        bands: [[90, "A*", "Outstanding"], [80, "A", "Excellent"], [70, "B", "Very good"], [60, "C", "Good"], [50, "D", "Satisfactory"], [40, "E", "Fair"], [30, "F", "Weak"], [20, "G", "Poor"], [0, "U", "Ungraded"]].map(([min, letter, remark]) => ({ min, letter, remark })),
      }),
    ),
  );
  await page.route(/\/api\/courses/, (r) => r.fulfill(ok([{ id: 11, title: "Mathematics", code: "MAT" }, { id: 12, title: "English", code: "ENG" }, { id: 13, title: "Applied Physics", code: "PHY" }])));
  return sent;
}

const studio = (page: Page) => page.getByTestId("image-studio");
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

test("settings: trim the empty edges, enlarge the logo, save it on the cards and in the MIS", async ({ page }) => {
  const sent = await mockSettings(page);
  await page.goto("/taskmentor/report-cards/settings");
  await expect(page.getByAltText("The logo on the card")).toBeVisible();
  await page.getByTestId("edit-logo").click();
  const s = studio(page);
  await expect(s.getByText("600 × 400 px")).toBeVisible();
  await expect(page.getByTestId("image-studio-save")).toBeDisabled();

  await s.getByRole("button", { name: "Trim the edges" }).click();
  await expect(s.getByText(/Empty edges cut/)).toBeVisible();
  await expect(s.getByText("202 × 102 px")).toBeVisible();
  await shot(page, "studio-crop");

  await s.getByRole("button", { name: "On the card" }).click();
  await s.getByRole("button", { name: "Large", exact: true }).click();
  await expect(s.getByTestId("logo-on-card").getByRole("img")).toBeVisible();
  await shot(page, "studio-on-card");

  await page.getByTestId("image-studio-save").click();
  await expect(s.getByRole("checkbox", { name: /school's logo in the MIS/ })).toBeChecked();
  await expect(s.getByText(/PNG · 202 × 102 px/)).toBeVisible();
  await shot(page, "studio-save");
  await page.getByTestId("image-studio-confirm").click();
  await expect(s).toBeHidden();
  expect(sentPng(sent.saves[0])).toEqual({ w: 202, h: 102 });
  expect(sent.saves[0].toString("latin1")).toMatch(/name="logo_height"\r\n\r\n96\r\n/);
  expect(sent.saves[0].toString("latin1")).toMatch(/name="logo_max_width"\r\n\r\n300\r\n/);
  await expect.poll(() => sent.school.length).toBe(1);
  expect(sentPng(sent.school[0])).toEqual({ w: 202, h: 102 });
});

test("every tool changes the picture, and undo takes it back", async ({ page }) => {
  await mockSettings(page);
  await page.goto("/taskmentor/report-cards/settings");
  await page.getByTestId("edit-logo").click();
  const s = studio(page);
  const size = (t: string) => expect(s.getByText(t, { exact: false }).first()).toBeVisible();
  const tool = (name: string) => s.getByRole("navigation", { name: "Tools" }).getByRole("button", { name }).click();
  /** Colour of the canvas at a fraction of its size. */
  const pixel = (x: number, y: number) =>
    s.locator("canvas").evaluate((c: HTMLCanvasElement, at) => Array.from(c.getContext("2d")!.getImageData(Math.floor(c.width * at[0]), Math.floor(c.height * at[1]), 1, 1).data), [x, y]);
  await size("600 × 400 px");

  // Crop by dragging a corner, turn it.
  const h = (await page.getByTestId("crop-se").boundingBox())!;
  const area = (await page.getByTestId("crop-area").boundingBox())!;
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
  await page.mouse.down();
  await page.mouse.move(h.x + h.width / 2 - area.width / 4, h.y + h.height / 2, { steps: 4 });
  await page.mouse.up();
  await size("450 × 400 px");
  await s.getByRole("button", { name: "Right", exact: true }).click();
  await size("400 × 450 px");
  await page.keyboard.press(`${MOD}+z`);
  await page.keyboard.press(`${MOD}+z`);
  await size("600 × 400 px");

  await tool("Resize");
  await s.getByRole("spinbutton", { name: "Width" }).fill("300");
  await s.getByRole("spinbutton", { name: "Width" }).press("Enter");
  await size("300 × 200 px");
  await shot(page, "studio-resize");

  await tool("Colours");
  await expect.poll(() => pixel(0.5, 0.5)).toEqual([37, 99, 235, 255]);
  await s.getByRole("button", { name: "Black and white" }).click();
  await expect.poll(async () => new Set((await pixel(0.5, 0.5)).slice(0, 3)).size).toBe(1);
  await shot(page, "studio-colours");
  await s.getByRole("button", { name: "Original", exact: true }).click();

  await tool("Background");
  await s.getByRole("button", { name: "Background #ffffff" }).click();
  await expect.poll(() => pixel(0.05, 0.05)).toEqual([255, 255, 255, 255]);
  await tool("Frame");
  await s.getByRole("button", { name: "Make it a circle" }).click();
  await expect.poll(async () => (await pixel(0.02, 0.02))[3]).toBe(0);
  await shot(page, "studio-frame");

  // Rub out the middle of the box, down to the white background.
  await tool("Brush");
  const c = (await s.locator("canvas").boundingBox())!;
  await page.mouse.move(c.x + c.width / 2 - 30, c.y + c.height / 2);
  await page.mouse.down();
  await page.mouse.move(c.x + c.width / 2 + 30, c.y + c.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => pixel(0.5, 0.5)).toEqual([255, 255, 255, 255]);
  await shot(page, "studio-brush");

  await tool("Text");
  await s.getByRole("button", { name: "Add text" }).click();
  await s.getByRole("textbox", { name: "Text", exact: true }).fill("Est. 2019");
  await shot(page, "studio-text");

  // Leaving asks first.
  await s.getByRole("button", { name: "Close" }).click();
  await expect(s.getByText("Leave without saving?")).toBeVisible();
  await s.getByRole("button", { name: "Discard" }).click();
  await expect(s).toBeHidden();
});

for (const [w, h, name] of [[390, 844, "phone"], [820, 1180, "tablet"], [1440, 900, "desktop"]] as const)
  for (const theme of ["light", "dark"] as const)
    test(`settings and studio fit a ${name} (${theme})`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      await setAppTheme(page, theme);
      await mockSettings(page);
      await page.goto("/taskmentor/report-cards/settings");
      await expect(page.getByTestId("band-rows")).toBeVisible();
      await expect(page.getByAltText("The logo on the card")).toBeVisible();
      await noSideScroll(page);
      await shot(page, `settings-${name}-${theme}`);
      await page.getByTestId("group-0").scrollIntoViewIfNeeded();
      await shot(page, `settings-${name}-${theme}-2`);
      await page.getByTestId("edit-logo").click();
      await expect(studio(page).getByText("600 × 400 px")).toBeVisible();
      await expect(page.getByTestId("crop-area")).toBeInViewport();
      await expect(studio(page).getByRole("button", { name: "On the card" })).toBeAttached();
      await noSideScroll(page);
      await shot(page, `studio-${name}-${theme}`);
    });

test("Report Card Studio: a click on the logo edits it at its source, the school brand", async ({ page }) => {
  await openStudio(page);
  await page.route(/\/api\/report-card-templates\/assets\/\d+/, (r) => r.fulfill({ status: 200, contentType: "image/png", headers: CORS_HEADERS, body: LOGO }));
  await dismissHints(page);
  const slot = card(page).locator('[data-asset="logo"]').first();
  // An empty slot asks for a file.
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), slot.click()]);
  await chooser.setFiles({ name: "logo.png", mimeType: "image/png", buffer: LOGO });
  await expectToast(page, /School logo updated/);
  const before = (await slot.boundingBox())!;

  await slot.click();
  const s = studio(page);
  await expect(s.getByText("600 × 400 px")).toBeVisible();
  await s.getByRole("button", { name: "Trim the edges" }).click();
  await s.getByRole("button", { name: "On the card" }).click();
  await s.getByRole("button", { name: "Extra large" }).click();
  await page.getByTestId("image-studio-save").click();
  await expect(s.getByRole("radio", { name: /The school brand/ })).toBeChecked();
  const upload = page.waitForRequest((r) => r.method() === "POST" && r.url().endsWith("/report-card-templates/assets"));
  const brand = page.waitForRequest((r) => r.method() === "PATCH" && r.url().endsWith("/report-card-templates/brand") && !!(r.postDataJSON() as { theme: { logo_height?: number } }).theme.logo_height);
  await shot(page, "rcs-save");
  await page.getByTestId("image-studio-confirm").click();
  await expect(s).toBeHidden();
  expect(sentPng((await upload).postDataBuffer()!)).toEqual({ w: 202, h: 102 });
  expect(((await brand).postDataJSON() as { theme: Record<string, unknown> }).theme).toMatchObject({ logo: expect.stringMatching(/^asset:\d+$/), logo_height: 136, logo_max_width: 425 });
  await expect.poll(async () => (await slot.boundingBox())!.height).toBeGreaterThan(before.height * 1.5);
  await shot(page, "rcs-after");
});
