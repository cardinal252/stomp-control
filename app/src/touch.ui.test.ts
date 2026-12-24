// Touch on phones: swipes for the presets and the bottom bar, the Faces view as pictures, and the Captures lists.
import { tick } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import fx from "../public/tree.json";
import App from "./App.svelte";
import { models } from "./lib/models.svelte";
import { FACES_ZOOM_START } from "./lib/prefs";
import { store } from "./lib/store.svelte";
import * as t3k from "./lib/tone3000";
import { viewport } from "./lib/viewport.svelte";
import { touch } from "./touch.testkit";

beforeEach(async () => {
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(fx))));
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.scrollTo = vi.fn() as never;
  viewport.phone = viewport.narrow = true;
  t3k.resetDemo();
  await store.connect("sim");
});
afterEach(async () => {
  models.reset();
  cleanup();
  await store.disconnect();
  viewport.phone = viewport.narrow = viewport.short = false;
  store.drawerOpen = false;
  store.chainView = "grid";
  store.facesZoom = FACES_ZOOM_START;
  vi.unstubAllGlobals();
  localStorage.clear();
});

const drag = async (el: Element, from: number[], to: number[]) => { touch(el, "touchstart", from); touch(el, "touchmove", to); touch(el, "touchend"); await tick(); };

describe("swipes", () => {
  it("from the left edge brings the presets, and to the left puts them away", async () => {
    render(App);
    const body = screen.getByTestId("chain");
    await drag(body, [200, 300], [300, 300]);
    expect(store.drawerOpen).toBe(false);
    await drag(body, [5, 300], [100, 300]);
    expect(store.drawerOpen).toBe(true);
    await drag(body, [250, 300], [100, 300]);
    expect(store.drawerOpen).toBe(false);
  });
  it("a tap beside the presets closes them", async () => {
    render(App);
    store.drawerOpen = true;
    await fireEvent.click(await screen.findByTestId("drawer-backdrop"));
    expect(store.drawerOpen).toBe(false);
  });
  it("does nothing on a wide screen, except in Live", async () => {
    viewport.phone = viewport.narrow = false;
    render(App);
    await drag(screen.getByTestId("chain"), [5, 300], [100, 300]);
    expect(store.drawerOpen).toBe(false);
    store.enterLive();
    await drag(await screen.findByTestId("live-view"), [5, 300], [100, 300]);
    expect(store.drawerOpen).toBe(true);
  });
  it("down on the bottom bar folds it and up opens it", async () => {
    render(App);
    const bar = screen.getByTestId("bottom-bar");
    const small = () => bar.classList.contains("shrunk");
    await drag(bar, [100, 100], [100, 30]);
    expect(small()).toBe(false);
    await drag(bar, [100, 30], [100, 100]);
    expect(small()).toBe(true);
    await drag(bar, [100, 30], [100, 100]);
    expect(small()).toBe(true);
    await drag(bar, [100, 100], [100, 30]);
    expect(small()).toBe(false);
  });
});

describe("Faces on a phone", () => {
  beforeEach(() => { store.setChainView("faces"); render(App); });
  it("a tap on a plate opens its block; then only the chips stay, and a chip switches block", async () => {
    const plate = (await screen.findAllByTestId("face-tap"))[0];
    expect(plate.parentElement!.querySelector<HTMLElement>(".art")!.inert).toBe(true); // its knobs cannot be turned
    await fireEvent.click(plate);
    const first = store.selected;
    expect(first).not.toBeNull();
    expect(screen.queryByTestId("face-strip")).toBeNull();
    expect(screen.queryByTestId("zoom-in")).toBeNull();
    const chips = screen.getAllByTestId("face-chip");
    expect(chips.map((c) => c.getAttribute("aria-current")).filter((v) => v === "true")).toHaveLength(1);
    await fireEvent.click(chips[1]);
    expect(store.selected).not.toBe(first);
    expect(screen.getAllByTestId("face-chip")[1].getAttribute("aria-current")).toBe("true");
  });
  it("on its side the plates stay beside the editor", async () => {
    viewport.phone = false;
    viewport.short = true;
    await fireEvent.click((await screen.findAllByTestId("face-tap"))[0]);
    expect(screen.getByTestId("face-strip")).toBeTruthy();
    expect(screen.queryByTestId("zoom-in")).toBeNull();
  });
  it("two fingers apart zoom in and together zoom out, a step at a time", async () => {
    const strip = await screen.findByTestId("face-strip");
    const start = store.facesZoom;
    touch(strip, "touchstart", [100, 100], [200, 100]);
    expect(touch(strip, "touchmove", [100, 100], [210, 100]).defaultPrevented).toBe(true);
    expect(store.facesZoom).toBe(start);
    touch(strip, "touchmove", [100, 100], [230, 100]);
    expect(store.facesZoom).toBe(start + 1);
    touch(strip, "touchmove", [100, 100], [180, 100]);
    expect(store.facesZoom).toBe(start);
    touch(strip, "touchend");
    touch(strip, "touchmove", [100, 100], [400, 100]);
    expect(store.facesZoom).toBe(start);
  });
  it("one finger scrolls the strip, but not from the left edge, which is for the presets", async () => {
    const strip = await screen.findByTestId("face-strip");
    touch(strip, "touchstart", [200, 100]);
    expect(touch(strip, "touchmove", [150, 100]).defaultPrevented).toBe(false);
    touch(strip, "touchcancel");
    touch(strip, "touchstart", [5, 100]);
    expect(touch(strip, "touchmove", [50, 100]).defaultPrevented).toBe(true);
  });
});

describe("Captures and IRs on a phone", () => {
  const open = async (kind: "amp" | "ir") => { render(App); await models.show("library"); models.setKind(kind); await screen.findByTestId("models-sheet"); };
  const slot = () => screen.getAllByTestId("mm-more-tools")[0].closest("li") as HTMLElement;
  it("shows one list at a time", async () => {
    await open("ir");
    expect(screen.getByTestId("mm-pane-pedal")).toBeTruthy();
    expect(screen.queryByTestId("mm-pane-library")).toBeNull();
    expect(screen.queryByTestId("mm-import")).toBeNull();
    await fireEvent.click(screen.getByTestId("mm-show-library"));
    expect(screen.queryByTestId("mm-pane-pedal")).toBeNull();
    expect(screen.getByTestId("mm-import")).toBeTruthy();
    await fireEvent.click(screen.getByTestId("mm-show-pedal"));
    expect(screen.getByTestId("mm-pane-pedal")).toBeTruthy();
  });
  it("a pedal row's … opens rename, download and delete with words, and closes them again", async () => {
    await open("amp");
    expect(screen.queryByTestId("mm-pedal-rename")).toBeNull();
    await fireEvent.click(screen.getAllByTestId("mm-more-tools")[0]);
    for (const id of ["mm-pedal-rename", "mm-pedal-download", "mm-pedal-delete"]) expect(within(slot()).getByTestId(id).textContent!.trim().length, id).toBeGreaterThan(2);
    await fireEvent.click(screen.getByTestId("mm-pedal-delete"));
    expect(screen.getByTestId("mm-pedal-delete-ask")).toBeTruthy();
    await fireEvent.click(screen.getByTestId("mm-pedal-delete-no"));
    expect(screen.queryByTestId("mm-pedal-delete-ask")).toBeNull();
    await fireEvent.click(screen.getByTestId("mm-pedal-rename"));
    expect(models.rename).not.toBeNull();
    models.rename = null;
    await fireEvent.click(await waitFor(() => screen.getAllByTestId("mm-more-tools")[0]));
    expect(screen.queryByTestId("mm-pedal-rename")).toBeNull();
  });
  it("a library row's … opens its tools, and Delete still asks first", async () => {
    await open("amp");
    await fireEvent.click(screen.getAllByTestId("mm-more-tools")[0]);
    await fireEvent.click(screen.getByTestId("mm-pedal-download"));
    await fireEvent.click(screen.getByTestId("mm-show-library"));
    await fireEvent.click((await screen.findAllByTestId("mm-more-tools"))[0]);
    for (const id of ["mm-send", "mm-move", "mm-delete"]) expect(screen.getByTestId(id).textContent!.trim().length, id).toBeGreaterThan(2);
    await fireEvent.click(screen.getByTestId("mm-info-toggle"));
    expect(models.infoId).not.toBeNull();
    await fireEvent.click(screen.getByTestId("mm-delete"));
    await fireEvent.click(screen.getByTestId("mm-delete-no"));
    await fireEvent.click(screen.getByTestId("mm-move"));
    models.reset();
  });
});
