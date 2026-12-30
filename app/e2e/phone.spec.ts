// Phone layout, upright and on its side: nothing cut off, nothing covering anything else. The browser has no Dynamic
// Island, so its safe areas are stood in for through the `--safe-*` variables the layout uses.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { centre, openDemo, tile, Touch } from "./helpers";

const box = async (l: Locator) => { const b = await l.boundingBox(); expect(b).not.toBeNull(); return b!; };
const overlap = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
  a.x < b.x + b.width - 0.5 && b.x < a.x + a.width - 0.5 && a.y < b.y + b.height - 0.5 && b.y < a.y + a.height - 0.5;
const ISLAND = 62;
async function onItsSide(page: Page, width = 874, height = 402) {
  await page.setViewportSize({ width, height });
  await page.addStyleTag({ content: `:root { --safe-left: ${ISLAND}px; --safe-right: ${ISLAND}px; }` });
}

test.beforeEach(async ({ page }) => { await openDemo(page); });

for (const width of [375, 390, 440]) {
  test(`${width} px: the header is one row of full-size buttons, and the menu fits`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const ids = ["sidebar-toggle", "undo", "redo", "compare", "live", "save", "header-menu"];
    const b = await Promise.all(ids.map((id) => box(page.getByTestId(id))));
    for (const [i, r] of b.entries()) {
      expect(r.width, ids[i]).toBeGreaterThanOrEqual(43.5);
      expect(r.y, ids[i]).toBeCloseTo(b[0].y, 0);
      expect(r.x + r.width, ids[i]).toBeLessThanOrEqual(width);
      if (i) expect(overlap(b[i - 1], r), `${ids[i - 1]} / ${ids[i]}`).toBe(false);
    }
    await page.getByTestId("header-menu").tap();
    const pop = await box(page.getByTestId("header-menu-pop"));
    expect(pop.x).toBeGreaterThanOrEqual(0);
    expect(pop.x + pop.width).toBeLessThanOrEqual(width);
    await page.getByTestId("open-settings").tap();
    await expect(page.getByTestId("header-menu")).toBeHidden();
  });
}

test("the presets drawer starts right under the header", async ({ page }) => {
  await page.getByTestId("sidebar-toggle").tap();
  const head = await box(page.locator("header"));
  expect((await box(page.getByTestId("preset-list"))).y).toBeCloseTo(head.y + head.height, 0);
});

test("the presets drawer stays open while picking, and closes by a tap beside it", async ({ page }) => {
  const list = page.getByTestId("preset-list");
  await page.getByTestId("sidebar-toggle").tap();
  await page.getByTestId("preset-item").nth(1).tap();
  await expect(list).toBeVisible();
  await page.touchscreen.tap(370, 400);
  await expect(list).toBeHidden();
  await expect(page.getByTestId("block-title")).toHaveCount(0); // the tap reached nothing behind it
  await page.getByTestId("sidebar-toggle").tap();
  await expect(list).toBeVisible();
  await page.getByTestId("sidebar-toggle").tap();
  await expect(list).toBeHidden();
  await page.getByTestId("sidebar-toggle").tap();
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
});

test("the editor shows whole knobs, the chosen block and buttons that cover nothing", async ({ page }) => {
  for (const name of [/^Compressor$/, /^Reverb$/]) {
    await tile(page, name).tap();
    const dock = await box(page.getByTestId("editor-dock"));
    const bar = await box(page.getByTestId("bottom-bar"));
    expect(dock.y + dock.height).toBeLessThanOrEqual(bar.y);
    expect(dock.height).toBeGreaterThan(380);
    const [tpl, x, exp] = await Promise.all(["tpl-menu", "close-editor", "expand-editor"].map((id) => box(page.getByTestId(id))));
    expect(overlap(tpl, x)).toBe(false);
    expect(overlap(tpl, exp)).toBe(false);
    // the block's tile is on screen above the editor
    await expect.poll(async () => { const t = await box(tile(page, name).locator(".tile")); return t.y + t.height <= dock.y; }).toBe(true);
    await page.getByTestId("close-editor").tap();
  }
});

test("expanded, the editor's last control can be scrolled above the bottom bar", async ({ page }) => {
  await tile(page, /^Compressor$/).tap();
  await page.getByTestId("expand-editor").tap();
  const last = page.getByTestId("editor-dock").getByTestId("param").last();
  await last.scrollIntoViewIfNeeded();
  const b = await box(last), bar = await box(page.getByTestId("bottom-bar")), dock = await box(page.getByTestId("editor-dock"));
  expect(dock.y + dock.height).toBeLessThanOrEqual(bar.y);
  expect(b.y + b.height).toBeLessThanOrEqual(bar.y);
});

for (const [w, h] of [[874, 402], [956, 440], [667, 375]] as const) {
  test(`on its side at ${w} x ${h}: chain, editor and bar share the screen clear of the island`, async ({ page }) => {
    await onItsSide(page, w, h);
    const bar = await box(page.getByTestId("bottom-bar"));
    expect(bar.height).toBeLessThan(60);
    expect((await box(page.getByTestId("chain"))).height).toBeGreaterThan(h * 0.6);
    await page.getByTestId("bar-size").tap(); // the sliders are a tap away
    await expect(page.getByTestId("bottom-bar").getByTestId("slider").first()).toBeVisible();
    expect((await box(page.getByTestId("bottom-bar"))).height).toBeLessThan(130);
    await page.getByTestId("bar-size").tap();
    await tile(page, /^Compressor$/).tap();
    const dock = await box(page.getByTestId("editor-dock")); // waits for it to open, then the chain makes room
    const chain = await box(page.getByTestId("chain"));
    expect(overlap(chain, dock)).toBe(false);
    expect(chain.x).toBeGreaterThanOrEqual(ISLAND - 0.5);
    expect(dock.x + dock.width).toBeLessThanOrEqual(w - ISLAND + 0.5);
    expect(dock.y + dock.height).toBeLessThanOrEqual(bar.y + 0.5);
    for (const id of ["sidebar-toggle", "header-menu", "tuner", "edit-toggle"]) {
      const b = await box(page.getByTestId(id));
      expect(b.x, id).toBeGreaterThanOrEqual(ISLAND - 0.5);
      expect(b.x + b.width, id).toBeLessThanOrEqual(w - ISLAND + 0.5);
    }
  });
}

test("the tuner on its side: note, dial and settings all on screen", async ({ page }) => {
  await onItsSide(page);
  await page.getByTestId("tuner").tap();
  for (const id of ["tuner-needle", "tuner-cents", "tuner-ref"]) {
    const b = await box(page.getByTestId(id));
    expect(b.y + b.height, id).toBeLessThanOrEqual(402);
    expect(b.x, id).toBeGreaterThanOrEqual(ISLAND - 0.5);
    expect(b.x + b.width, id).toBeLessThanOrEqual(874 - ISLAND + 0.5);
  }
});

test("Live on its side: the preset and all three footswitches and the knobs fit, clear of the island", async ({ page }) => {
  await onItsSide(page);
  await page.getByTestId("live").tap();
  expect((await box(page.getByTestId("live-controls"))).x).toBeGreaterThanOrEqual(ISLAND - 0.5);
  for (let i = 0; i < 3; i++) {
    const b = await box(page.getByTestId("live-fs").nth(i));
    expect(b.y + b.height).toBeLessThanOrEqual(402);
  }
  // the knobs' names too, above the home indicator (20 px)
  const knobs = page.getByTestId("live-knob");
  for (let i = 0; i < await knobs.count(); i++) {
    const b = await box(knobs.nth(i));
    expect(b.y + b.height).toBeLessThanOrEqual(402 - 20);
  }
});

test("Live's Stomp view on its side keeps every block clear of the island", async ({ page }) => {
  await onItsSide(page);
  await page.getByTestId("live").tap();
  await page.getByTestId("live-stomp").tap();
  await expect(page.getByTestId("stomp-board")).toBeVisible();
  const b = await box(page.getByTestId("stomp-board"));
  expect(b.x).toBeGreaterThanOrEqual(ISLAND - 0.5);
  expect(b.x + b.width).toBeLessThanOrEqual(874 - ISLAND + 0.5);
});

test("a swipe from the left edge brings the presets, and one to the left puts them away", async ({ page }) => {
  const touch = await Touch.on(page), list = page.getByTestId("preset-list");
  await touch.drag({ x: 200, y: 400 }, { x: 330, y: 405 }); // from the middle: not the edge
  await expect(list).toBeHidden();
  await touch.drag({ x: 6, y: 400 }, { x: 160, y: 405 });
  await expect(list).toBeVisible();
  await touch.drag({ x: 240, y: 400 }, { x: 60, y: 405 });
  await expect(list).toBeHidden();
});

test("a swipe up from the bottom bar brings the global volume, down folds it, and a slider keeps its own drag", async ({ page }) => {
  const touch = await Touch.on(page), bar = page.getByTestId("bottom-bar"), sliders = bar.getByTestId("slider");
  await expect(sliders.first()).toBeVisible();
  const own = await centre(sliders.first());
  await touch.drag(own, { x: own.x, y: own.y + 60 });
  await expect(sliders.first()).toBeVisible();
  const at = async () => { const b = await box(bar); return { x: 200, y: b.y + b.height - 6 }; };
  const top = await box(bar);
  await touch.drag({ x: 40, y: top.y + 24 }, { x: 40, y: top.y + 110 }); // on the label
  await expect(sliders.first()).toBeHidden();
  const p = await at();
  await touch.drag(p, { x: 200, y: p.y - 120 });
  await expect(sliders.first()).toBeVisible();
});

test("the captures list shows whole names, with the tools behind one button", async ({ page }) => {
  await page.getByTestId("header-menu").tap();
  await page.getByTestId("open-library").tap();
  await page.getByTestId("ls-tab-models").tap();
  const row = page.getByTestId("mm-pedal-row").nth(1);
  const name = row.locator(".nm");
  expect(await name.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  expect((await box(name)).width).toBeGreaterThan(150);
  await expect(row.getByTestId("mm-pedal-rename")).toHaveCount(0);
  await row.getByTestId("mm-more-tools").tap();
  for (const id of ["mm-pedal-rename", "mm-pedal-move", "mm-pedal-download", "mm-pedal-delete"]) {
    const b = await box(row.getByTestId(id));
    expect(b.height, id).toBeGreaterThanOrEqual(43.5);
    expect(b.x + b.width, id).toBeLessThanOrEqual(390);
  }
  await page.getByTestId("mm-show-library").tap();
  await expect(page.getByTestId("mm-pane-library")).toBeVisible();
  await expect(page.getByTestId("mm-pane-pedal")).toHaveCount(0);
});

test("the six capture lists of firmware 2.5.3 keep their names apart", async ({ page }) => {
  // The demo pedal is older and has three lists: add the ones 2.5.3 brought.
  await page.route("**/tree.json", async (route) => {
    const json = await (await route.fetch()).json();
    for (const p of ["pnam_list", "pnam_drive", "vxamp_list"]) json.nodes.push({ path: `root\\${p}`, meta: { desc: p, value: ["One", ""], type: "item", item_type: "list" } });
    await route.fulfill({ json });
  });
  await openDemo(page);
  await page.getByTestId("header-menu").tap();
  await page.getByTestId("open-library").tap();
  await page.getByTestId("ls-tab-models").tap();
  const tabs = page.locator('[data-testid^="mm-kind-"]');
  await expect(tabs).toHaveCount(6);
  for (const width of [375, 390, 440]) {
    await page.setViewportSize({ width, height: 844 });
    const b = [];
    for (const tab of await tabs.all()) {
      expect(await tab.evaluate((e) => e.scrollWidth <= e.clientWidth), `${width}: ${await tab.textContent()}`).toBe(true);
      b.push(await box(tab));
    }
    for (const [i, x] of b.entries()) for (const y of b.slice(i + 1)) expect(overlap(x, y)).toBe(false);
  }
});

test("Faces: whole names on a rail of their own, plates that scroll and open on a tap, chips to change block", async ({ page }) => {
  await page.getByTestId("chain-view-pick").getByText("Faces").tap();
  const strip = page.getByTestId("face-strip"), chips = page.getByTestId("face-chip");
  expect((await box(strip)).width).toBeGreaterThan(380);
  for (const i of [0, 1]) expect(await chips.nth(i).locator("span").evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  // a finger on the plate, knobs and all, moves the chain
  const plate = await box(page.getByTestId("face-tap").first()), touch = await Touch.on(page);
  await touch.drag({ x: plate.x + plate.width - 20, y: plate.y + 50 }, { x: 20, y: plate.y + 50 });
  await expect.poll(() => strip.evaluate((e) => e.scrollLeft)).toBeGreaterThan(50);
  await expect(page.getByTestId("block-title")).toHaveCount(0);
  // it comes to rest with a plate in the middle, and a swipe from the edge (for the presets) does not move it
  await expect.poll(async () => { const b = await box(page.getByTestId("face-tap").nth(1)); return Math.abs(b.x + b.width / 2 - 195); }).toBeLessThan(2);
  const rest = await strip.evaluate((e) => e.scrollLeft);
  await touch.drag({ x: 6, y: 400 }, { x: 160, y: 405 });
  await expect(page.getByTestId("preset-list")).toBeVisible();
  expect(await strip.evaluate((e) => e.scrollLeft)).toBe(rest);
  await page.keyboard.press("Escape");
  await chips.first().tap();
  await expect(chips.first()).toHaveAttribute("aria-current", "true");
  await page.waitForTimeout(500);
  await page.getByTestId("face-tap").first().tap();
  const title = page.getByTestId("block-title");
  const first = await title.textContent();
  await expect(strip).toHaveCount(0); // the editor takes its room
  await chips.nth(1).tap();
  await expect(title).not.toHaveText(first!);
  await page.getByTestId("close-editor").tap();
  await expect(strip).toBeVisible();
});

for (const [w, h] of [[834, 1210], [768, 1024], [744, 1133], [1194, 834], [874, 402]] as const) {
  test(`${w} px wide: the preset is in the middle of the screen`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    const t = await box(page.getByTestId("current-preset"));
    expect(Math.abs(t.x + t.width / 2 - w / 2)).toBeLessThan(1.5);
    const [ab, save] = await Promise.all(["compare", "save"].map((id) => box(page.getByTestId(id))));
    expect(overlap(ab, t) || overlap(save, t)).toBe(false);
  });
}

test("Live and Stomp keep the header, every button where it was, with Live lit", async ({ page }) => {
  const ids = ["sidebar-toggle", "undo", "redo", "compare", "live", "save", "header-menu"];
  const at = () => Promise.all([...ids.map((id) => box(page.getByTestId(id))), box(page.locator("header"))]);
  const before = await at();
  await page.getByTestId("live").tap();
  await expect(page.getByTestId("live-view")).toBeVisible();
  expect(await at()).toEqual(before);
  await page.getByTestId("live-stomp").tap();
  await expect(page.getByTestId("stomp-board")).toBeVisible();
  expect(await at()).toEqual(before);
  await expect(page.getByTestId("live")).toHaveClass(/lit/);
  await (await Touch.on(page)).drag({ x: 6, y: 400 }, { x: 160, y: 405 }); // the presets come over it too
  await expect(page.getByTestId("preset-list")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("preset-list")).toBeHidden();
  await page.getByTestId("live").tap();
  await expect(page.getByTestId("live-view")).toBeHidden();
});

for (const [w, h] of [[834, 1210], [744, 1133], [1024, 768]] as const) {
  test(`Stomp at ${w} px: the views, the arrows, the name and the tuner share a row without touching`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await page.getByTestId("open-library").tap();
    await page.getByTestId("ls-tab-setlists").tap();
    await page.getByTestId("sl-new-name").fill("Gig"); // with a setlist there is a Notes button too
    await page.getByTestId("sl-create").tap();
    await page.getByTestId("sl-pick").selectOption({ index: 1 });
    await page.getByTestId("sl-add").tap();
    await page.getByTestId("sl-active").check();
    await page.keyboard.press("Escape");
    await page.getByTestId("live").tap();
    await page.getByTestId("live-stomp").tap();
    const row = await Promise.all(["live-notes-toggle", "live-prev", "live-preset", "live-next", "live-tuner"].map((id) => box(page.getByTestId(id))));
    for (let i = 1; i < row.length; i++) expect(row[i - 1].x + row[i - 1].width).toBeLessThanOrEqual(row[i].x);
    expect(row.at(-1)!.x + row.at(-1)!.width).toBeLessThanOrEqual(w);
  });
}

test("the bottom bar's sliders stay usable at every width, with the presets list open", async ({ page }) => {
  const sliders = page.getByTestId("bottom-bar").getByTestId("slider");
  for (const w of [900, 1024, 1199, 1200, 1210, 1280, 1359, 1360, 1440]) {
    await page.setViewportSize({ width: w, height: 834 });
    await expect(sliders).toHaveCount(w < 1360 ? 2 : 1);
    if (!(await page.getByTestId("preset-list").isVisible())) await page.getByTestId("sidebar-toggle").tap();
    await expect(page.getByTestId("preset-list")).toBeVisible();
    for (const s of await sliders.all()) expect((await box(s)).width, `${w} px`).toBeGreaterThanOrEqual(90);
    if (w >= 1024) expect((await box(page.getByTestId("bottom-bar"))).height, `one row at ${w} px`).toBeLessThan(70);
  }
});

/** Checks that every knob drawn on a plate is within its panel. */
async function knobsOnPlate(plate: Locator, label: string) {
  const { panel, knobs } = await plate.evaluate((el) => {
    const r = (e: Element) => { const b = e.getBoundingClientRect(); return { x: b.left, y: b.top, width: b.width, height: b.height }; };
    return { panel: r(el.querySelector(".box")!), knobs: [...el.querySelectorAll('[data-testid="face-knob"], [data-testid="face-rotary-knob"]')].map(r) };
  });
  expect(knobs.length, label).toBeGreaterThan(3);
  for (const k of knobs) {
    expect(k.x, label).toBeGreaterThanOrEqual(panel.x - 1);
    expect(k.x + k.width, label).toBeLessThanOrEqual(panel.x + panel.width + 1);
    expect(k.y + k.height, label).toBeLessThanOrEqual(panel.y + panel.height + 1);
  }
  return { panel, knobs };
}

for (const [width, height] of [[375, 667], [402, 874], [500, 1100], [874, 402]]) {
  test(`${width} x ${height}: the delay, reverb and rotary faceplates keep every knob on the plate`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.addInitScript(() => { localStorage.setItem("stomp.controlStyle", "faceplates"); localStorage.setItem("stomp.liveView", "stomp"); });
    // The demo chain with a Rotary in its empty tenth slot.
    await page.route("**/tree.json", async (route) => {
      const tree = await (await route.fetch()).json();
      tree.nodes.find((n: { path: string }) => n.path === "root\\app\\router").meta.value[0][18] = "root\\app\\rotary";
      await route.fulfill({ json: tree });
    });
    await openDemo(page);
    for (const name of ["Delay", "Reverb", "Rotary"]) {
      await tile(page, name).first().click();
      await expect(page.getByTestId("block-title")).toHaveText(name);
      const { knobs } = await knobsOnPlate(page.getByTestId("faceplate"), `${name} in the editor`);
      if (name !== "Rotary") for (const k of knobs.slice(1)) expect(k.width, "full size").toBeCloseTo(76, 0);
    }
    // The Stomp board scales the whole plate instead: the rotary stays beside the knobs, whatever the screen's width.
    await page.getByTestId("live").click();
    for (const id of ["delay", "reverb", "rotary"]) {
      const { knobs } = await knobsOnPlate(page.locator(`[data-testid="stomp"][data-path="root\\\\app\\\\${id}"] [data-testid="faceplate"]`), `${id} on the board`);
      if (id !== "rotary") expect(knobs[0].x + knobs[0].width, id).toBeLessThan(knobs[1].x);
    }
  });
}

for (const language of ["en", "de", "nl", "it", "fr", "es", "cs"]) {
  test(`${language}: a capture's four tools stay on a 375 px screen`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.evaluate((l) => localStorage.setItem("stomp.locale", l), language);
    await page.reload();
    await page.getByTestId("connect-demo").tap();
    await expect(page.locator("html")).toHaveAttribute("lang", language);
    await page.getByTestId("header-menu").tap();
    await page.getByTestId("open-library").tap();
    await page.getByTestId("ls-tab-models").tap();
    const row = page.getByTestId("mm-pedal-row").nth(1);
    await row.getByTestId("mm-more-tools").tap();
    const tools = [];
    for (const id of ["mm-pedal-rename", "mm-pedal-move", "mm-pedal-download", "mm-pedal-delete"]) {
      const b = await box(row.getByTestId(id));
      expect(b.x, id).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width, id).toBeLessThanOrEqual(375);
      tools.push(b);
    }
    for (const [i, x] of tools.entries()) for (const y of tools.slice(i + 1)) expect(overlap(x, y)).toBe(false);
  });
}
