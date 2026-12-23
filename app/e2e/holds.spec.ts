// Real pointer input: press and hold to type a value, double-click from the full-screen grid, the model picker's focus
// and Live's Stomp view. Runs with a mouse (Chromium and WebKit) and with touch.
import { expect, test, type Page } from "@playwright/test";
import { centre, openDemo, tile, tiles, Touch } from "./helpers";

test.beforeEach(async ({ page }) => { await openDemo(page); });

async function hold(page: Page, at: { x: number; y: number }, touch: boolean) {
  if (touch) return (await Touch.on(page)).longPress(at.x, at.y);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
}

test("holding a dial opens the typing box, which keeps the focus and takes a value", async ({ page, hasTouch }) => {
  await tile(page, /^Amp$/).first().click();
  const dial = page.getByTestId("dial").first();
  await dial.scrollIntoViewIfNeeded();
  const before = await dial.getAttribute("aria-valuenow");
  await hold(page, await centre(dial), !!hasTouch);
  const box = page.getByTestId("dial-value-input");
  await page.waitForTimeout(400); // any click the release turns into has arrived
  await expect(box).toBeFocused();
  expect(await dial.getAttribute("aria-valuenow")).toBe(before);
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await expect(box).toBeHidden();
  expect(await dial.getAttribute("aria-valuenow")).not.toBe(before);
});

test("holding a value or a slider track opens the box without moving the value", async ({ page, hasTouch }) => {
  const value = page.getByTestId("preset-level"), before = await value.textContent();
  const box = page.getByTestId("preset-level-input");
  await hold(page, await centre(value), !!hasTouch);
  await page.waitForTimeout(400);
  await expect(box).toBeFocused();
  await page.keyboard.press("Escape");
  const s = await centre(page.getByTestId("bottom-bar").getByTestId("slider").last());
  await hold(page, { x: s.x + s.width * 0.4, y: s.y }, !!hasTouch);
  await page.waitForTimeout(400);
  await expect(box).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(value).toHaveText(before!);
});

test("double-click in the full-screen grid only switches the block; a click opens it", async ({ page, hasTouch }) => {
  const t = tiles(page).nth(4), led = await t.locator(".led").getAttribute("class");
  const c = await centre(t);
  if (hasTouch) await (await Touch.on(page)).doubleTap(c.x, c.y);
  else await page.mouse.dblclick(c.x, c.y);
  await expect(t.locator(".led")).not.toHaveClass(led!);
  await page.waitForTimeout(700);
  await expect(page.getByTestId("editor-dock")).toBeHidden();
  if (hasTouch) await (await Touch.on(page)).tap(c.x, c.y);
  else await page.mouse.click(c.x, c.y);
  await expect(page.getByTestId("editor-dock")).toBeVisible();
});

test("the model picker opens without focusing its search; typing searches", async ({ page }) => {
  await tile(page, /^Amp$/).first().click();
  await page.getByTestId("model-row").first().click();
  const search = page.getByRole("searchbox", { name: "Search captures" });
  await expect(search).toBeVisible();
  await expect(search).not.toBeFocused();
  await page.keyboard.type("cali");
  await expect(search).toHaveValue("cali");
});

test("Add effect opens without focusing its search; typing searches", async ({ page }) => {
  await page.getByTestId("empty-slot").first().click();
  const search = page.getByTestId("picker-search");
  await expect(search).toBeVisible();
  await expect(search).not.toBeFocused();
  await page.keyboard.type("delay");
  await expect(search).toHaveValue("delay");
});

test.describe("Live's Stomp view", () => {
  // The board paints a dozen detailed faceplates at once. WebKit on a CI runner (software rendering, two workers, video
  // on) takes over 4 s for that, against about 0.2 s on a Mac, so these tests wait longer; what they check is the same.
  test.use({ actionTimeout: 20_000 });
  test.beforeEach(({ browserName }) => { test.slow(browserName === "webkit", "software rendering of the faceplates"); });
  const patient = expect.configure({ timeout: 20_000 });

  test("fits on the screen and Tap blocks switches a pedal", async ({ page }) => {
    await page.getByTestId("live").click();
    await page.getByTestId("live-stomp").click();
    const first = page.getByTestId("stomp").first();
    await patient(page.getByTestId("stomp").last()).toBeInViewport({ ratio: 1 });
    await page.getByTestId("live-tap-blocks").click();
    const was = await first.getAttribute("aria-pressed");
    await first.click();
    await patient(first).not.toHaveAttribute("aria-pressed", was!);
  });

  test("Choose leaves a pedal off the board in this preset only", async ({ page }) => {
    await page.getByTestId("live").click();
    await page.getByTestId("live-stomp").click();
    const cards = page.getByTestId("stomp");
    const all = await cards.count();
    await page.getByTestId("stomp-choose").click();
    await cards.first().click();
    await patient(cards.first()).toHaveAttribute("aria-pressed", "false");
    await page.getByTestId("stomp-choose").click();
    await patient(cards).toHaveCount(all - 1);
    const preset = page.getByTestId("live-preset"), name = await preset.textContent();
    await page.getByTestId("live-next").click();
    await patient(preset).not.toHaveText(name!);
    await patient(page.locator('[data-testid="stomp"][data-path="root\\\\app\\\\gate"]')).toHaveCount(1);
    await page.getByTestId("live-prev").click();
    await patient(preset).toHaveText(name!);
    await patient(cards).toHaveCount(all - 1);
  });
});
