// Chain "Faces" view: the faceplates in a sideways-scrolling strip, as the alternative to the tile grid.
import { expect, test } from "@playwright/test";
import { openDemo } from "./helpers";

test.beforeEach(async ({ page }) => { await openDemo(page); });

test("Grid is the default; Faces shows a plate per block and Grid brings the tiles back", async ({ page }) => {
  await expect(page.getByTestId("chain-faces")).toHaveCount(0);
  const tileCount = await page.getByTestId("chain-slot").count();
  await page.getByRole("button", { name: "Faces", exact: true }).click();
  await expect(page.getByTestId("chain-faces")).toBeVisible();
  await expect(page.getByTestId("face-chip")).not.toHaveCount(0);
  await page.getByRole("button", { name: "Grid", exact: true }).click();
  await expect(page.getByTestId("chain-faces")).toHaveCount(0);
  await expect(page.getByTestId("chain-slot")).toHaveCount(tileCount);
});

test("the strip scrolls sideways, a chip jumps to its block and the choice is remembered", async ({ page }) => {
  await page.getByRole("button", { name: "Faces", exact: true }).click();
  const strip = page.getByTestId("face-strip");
  await expect(strip).toBeVisible();
  const chips = page.getByTestId("face-chip");
  const last = chips.last();
  await last.click();
  await expect(last).toHaveAttribute("aria-current", "true");
  await expect.poll(() => strip.evaluate((e) => e.scrollLeft)).toBeGreaterThan(0); // the scroll is animated
  await page.getByRole("button", { name: "Previous block" }).click();
  await expect(last).toHaveAttribute("aria-current", "false");
  await page.reload();
  await page.getByTestId("connect-demo").click();
  await expect(page.getByTestId("chain-faces")).toBeVisible();
});

test("zoom steps from 75 % and Open panel selects the block", async ({ page }) => {
  await page.getByRole("button", { name: "Faces", exact: true }).click();
  await expect(page.getByTestId("zoom-level")).toHaveText("75%");
  await page.getByTestId("zoom-in").click();
  await expect(page.getByTestId("zoom-level")).toHaveText("88%");
  await page.getByTestId("zoom-out").click();
  await page.getByTestId("zoom-out").click();
  await expect(page.getByTestId("zoom-level")).toHaveText("63%");
  await page.getByTestId("face-open").first().click();
  await expect(page.getByTestId("block-title")).toBeVisible();
});

test("zooming scales the whole plate, lettering included, and the strip makes room for it", async ({ page }) => {
  await page.getByRole("button", { name: "Faces", exact: true }).click();
  const plate = page.locator("[data-plate]").first();
  // Ratios to the plate's width: they must not change with the zoom. `zoom` is not used, because iPad WebKit does not
  // apply it to text (desktop engines do, so only its absence can be checked here).
  const read = () => plate.evaluate((el) => {
    const frame = el.querySelector(".frame")!, art = frame.firstElementChild as HTMLElement;
    const f = frame.getBoundingClientRect(), a = art.getBoundingClientRect();
    const words = [...art.querySelectorAll("*")].filter((e) => e.childElementCount === 0 && e.textContent?.trim());
    return { width: a.width, frame: [f.width, f.height], art: [a.width, a.height], words: words.map((e) => e.getBoundingClientRect().width / a.width), zoom: getComputedStyle(art).zoom };
  });
  const at75 = await read();
  await page.getByTestId("zoom-out").click();
  await page.getByTestId("zoom-out").click();
  await expect(page.getByTestId("zoom-level")).toHaveText("50%");
  const at50 = await read();
  expect(at50.width / at75.width).toBeCloseTo(0.5 / 0.75, 2);
  expect(at50.words.length).toBeGreaterThan(0);
  at50.words.forEach((w, i) => expect(w).toBeCloseTo(at75.words[i], 2));
  for (const r of [at75, at50]) {
    expect(r.zoom).toBe("1");
    r.frame.forEach((v, i) => expect(v).toBeCloseTo(r.art[i], 0));
  }
});

test("zooming keeps the current plate in the middle", async ({ page }) => {
  await page.getByRole("button", { name: "Faces", exact: true }).click();
  const strip = page.getByTestId("face-strip"), chip = page.getByTestId("face-chip").filter({ hasText: "Amp" });
  await chip.click();
  const offCentre = () => strip.evaluate((s) => {
    const a = s.getBoundingClientRect(), b = s.querySelector(".slot.cur .stack")!.getBoundingClientRect();
    return Math.abs(a.left + a.width / 2 - (b.left + b.width / 2));
  });
  await expect.poll(offCentre).toBeLessThan(3);
  for (const id of ["zoom-out", "zoom-out", "zoom-in", "zoom-in", "zoom-in", "zoom-in", "zoom-in"]) {
    await page.getByTestId(id).click();
    await expect.poll(offCentre).toBeLessThan(3);
    await expect(chip).toHaveAttribute("aria-current", "true");
  }
});
