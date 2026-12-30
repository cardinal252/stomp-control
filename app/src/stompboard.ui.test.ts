// Live's Stomp view: a picture per block, lit or dimmed, that switches it on a tap and hides it from a hold.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { tick } from "svelte";
import fx from "../public/tree.json";
import LiveView from "./components/LiveView.svelte";
import { setlistsKey } from "./lib/library";
import { chainSlots, currentPreset, presetList } from "./lib/model";
import { loadStompHidden } from "./lib/prefs";
import * as api from "./lib/api";
import { store } from "./lib/store.svelte";

const AMP = "root\\app\\amp";
const here = () => currentPreset(store.tree!);
const pedal = () => setlistsKey(store.unitKey, store.name);

beforeEach(async () => {
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(fx))));
  await store.connect("sim");
  store.setLiveStomp(false);
  store.enterLive();
});
afterEach(async () => { cleanup(); store.setLiveStomp(false); await store.disconnect(); vi.unstubAllGlobals(); localStorage.clear(); });

it("swaps the controls for one card per block, and remembers it", async () => {
  render(LiveView);
  expect(screen.queryByTestId("stomp-board")).toBeNull();
  await fireEvent.click(screen.getByTestId("live-stomp"));
  expect(screen.getAllByTestId("stomp")).toHaveLength(chainSlots(store.tree!).filter((s) => s.path).length);
  expect(screen.queryByTestId("live-knob")).toBeNull();
  expect(screen.getByTestId("live-preset")).toBeTruthy();
  expect(localStorage.getItem("stomp.liveView")).toBe("stomp");
  await fireEvent.click(screen.getByTestId("live-stomp"));
  expect(screen.queryByTestId("stomp-board")).toBeNull();
  expect(screen.getAllByTestId("live-knob").length).toBeGreaterThan(0);
});

it("lights what is on, follows the pedal, and a tap switches a block", async () => {
  store.setLiveStomp(true);
  render(LiveView);
  const amp = () => screen.getAllByTestId("stomp").find((s) => s.dataset.path === "root\\app\\amp")!;
  const lit = () => amp().classList.contains("on");
  store.tree!.get("root\\app\\amp\\on_off")!.value = "OFF"; // as a change read from the pedal does
  store.rev++;
  await tick();
  expect(lit()).toBe(false);
  expect(amp().textContent).toContain("Bypassed");
  expect(amp().getAttribute("aria-pressed")).toBe("false");
  await fireEvent.click(amp());
  await waitFor(() => expect(lit()).toBe(true));
  expect(store.editing).toBe(false);
});

it("follows a block switched on the pedal, and shows what was switched in the editor before", async () => {
  store.exitLive();
  store.setEditing(true);
  const power = `${AMP}\\on_off`, was = store.tree!.get(power)!.value, flipped = was === "ON" ? "OFF" : "ON";
  store.toggleBlock(AMP); // in the grid or the faces
  await waitFor(() => expect(store.tree!.get(power)!.value).toBe(flipped));
  store.setLiveStomp(true);
  store.enterLive();
  render(LiveView);
  const lit = () => screen.getAllByTestId("stomp").find((s) => s.dataset.path === AMP)!.classList.contains("on");
  expect(lit()).toBe(flipped === "ON");
  // like the pedal: the change comes back only from a read that covers it
  const read = vi.spyOn(api, "refreshPaths").mockImplementation(async (paths) => (paths.includes("root\\app") ? [{ path: power, value: was }] : []));
  await waitFor(() => expect(lit()).toBe(was === "ON"));
  read.mockRestore();
});

it("leaves out the blocks not chosen, remembers them, and switches nothing while choosing", async () => {
  store.setLiveStomp(true);
  const { unmount } = render(LiveView);
  const amp = () => screen.queryAllByTestId("stomp").find((s) => s.dataset.path === "root\\app\\amp");
  const all = screen.getAllByTestId("stomp").length;
  const power = store.tree!.get("root\\app\\amp\\on_off")!;
  const before = power.value;
  await fireEvent.click(screen.getByTestId("stomp-choose"));
  await fireEvent.click(amp()!);
  expect(amp()!.getAttribute("aria-pressed")).toBe("false");
  expect(amp()!.textContent).toContain("Hidden");
  expect(power.value).toBe(before);
  await fireEvent.click(screen.getByTestId("stomp-choose"));
  expect(amp()).toBeUndefined();
  expect(screen.getAllByTestId("stomp")).toHaveLength(all - 1);
  expect(loadStompHidden(pedal())).toEqual({ [here()]: ["root\\app\\amp"] });
  unmount();
  render(LiveView);
  expect(amp()).toBeUndefined();
  await fireEvent.click(screen.getByTestId("stomp-choose"));
  await fireEvent.click(amp()!);
  await fireEvent.click(screen.getByTestId("stomp-choose"));
  expect(screen.getAllByTestId("stomp")).toHaveLength(all);
  expect(loadStompHidden(pedal())).toEqual({});
});

it("says so when every block is left out", async () => {
  store.setLiveStomp(true);
  for (const s of chainSlots(store.tree!)) if (s.path) store.setStompShown(s.path, false);
  render(LiveView);
  expect(screen.queryAllByTestId("stomp")).toHaveLength(0);
  expect(screen.getByTestId("stomp-none")).toBeTruthy();
});

it("keeps a choice for each preset, across a reconnect", async () => {
  store.setLiveStomp(true);
  render(LiveView);
  const amp = () => screen.queryAllByTestId("stomp").find((s) => s.dataset.path === AMP);
  const start = here(), other = presetList(store.tree!).find((p) => p.name !== start)!.name;
  store.setStompShown(AMP, false);
  await tick();
  expect(amp()).toBeUndefined();
  await store.selectPreset(other);
  await waitFor(() => expect(here()).toBe(other));
  await tick();
  expect(amp()).toBeTruthy();
  await store.selectPreset(start);
  await tick();
  expect(amp()).toBeUndefined();
  await store.disconnect();
  await store.connect("sim");
  expect(store.stompHiddenIn(start)).toEqual([AMP]);
  expect(store.stompHiddenIn(other)).toEqual([]);
});

it("copies the choice with Save as, and forgets it with the preset", async () => {
  store.exitLive();
  store.setStompShown(AMP, false);
  const from = here();
  store.beginSaveAs(from);
  expect(await store.confirmStore("Stomp copy")).toBe(true);
  expect(store.stompHiddenIn("Stomp copy")).toEqual([AMP]);
  store.beginDelete(presetList(store.tree!).find((p) => p.name === "Stomp copy")!.index);
  expect(await store.confirmDelete()).toBe(true);
  expect(loadStompHidden(pedal())).toEqual({ [from]: [AMP] });
});

it("shows every block when the stored choice cannot be read", () => {
  for (const bad of ["{oops", "[1]", "null", '{"a":1}']) {
    localStorage.setItem("stomp.stompHidden.D", bad);
    expect(loadStompHidden("D")).toEqual({});
  }
  expect(store.stompHiddenIn("constructor")).toEqual([]);
});

it("goes from the notes to the board", async () => {
  const id = store.createSetlist("Gig");
  store.addToSetlist(id, String(store.tree!.get("root\\presets\\current")?.value ?? "x"));
  store.setActiveSetlist(id);
  store.liveNotes = true;
  store.setLiveStomp(true);
  render(LiveView);
  expect(screen.queryByTestId("stomp-board")).toBeNull();
  await fireEvent.click(screen.getByTestId("live-stomp"));
  expect(screen.getByTestId("stomp-board")).toBeTruthy();
});

it("holding a block opens a menu that hides it in this preset, and does not switch it", async () => {
  store.setLiveStomp(true);
  render(LiveView);
  const amp = () => screen.queryAllByTestId("stomp").find((s) => s.dataset.path === AMP);
  const power = store.tree!.get(`${AMP}\\on_off`)!, before = power.value;
  vi.useFakeTimers();
  try {
    await fireEvent.pointerDown(amp()!, { clientX: 50, clientY: 50, pointerId: 1, button: 0, isPrimary: true });
    vi.advanceTimersByTime(700);
  } finally { vi.useRealTimers(); }
  await tick();
  await fireEvent.pointerUp(amp()!, { pointerId: 1 });
  await fireEvent.click(amp()!);
  expect(power.value).toBe(before);
  await fireEvent.click(screen.getByTestId("stomp-hide"));
  expect(screen.queryByTestId("stomp-menu")).toBeNull();
  expect(amp()).toBeUndefined();
  expect(loadStompHidden(pedal())).toEqual({ [here()]: [AMP] });
});

it("Esc closes the block's menu and stays in Live", async () => {
  store.setLiveStomp(true);
  render(LiveView);
  await fireEvent.contextMenu(screen.getAllByTestId("stomp")[0], { clientX: 50, clientY: 50 });
  await fireEvent.keyDown(screen.getByTestId("stomp-menu"), { key: "Escape" });
  expect(screen.queryByTestId("stomp-menu")).toBeNull();
  expect(store.view).toBe("live");
});

it("the block's menu closes on a tap beside it, a right-click or a resize, and can open Choose", async () => {
  store.setLiveStomp(true);
  render(LiveView);
  const open = async () => { await fireEvent.contextMenu(screen.getAllByTestId("stomp")[0]); return screen.getByTestId("stomp-menu"); };
  const beside = (menu: HTMLElement) => menu.previousElementSibling as HTMLElement;
  // the click that ends a hold comes straight after it opens: that one does not close it
  await fireEvent.click(beside(await open()));
  expect(screen.queryByTestId("stomp-menu")).not.toBeNull();
  const now = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 1000);
  await fireEvent.click(beside(screen.getByTestId("stomp-menu")));
  now.mockRestore();
  expect(screen.queryByTestId("stomp-menu")).toBeNull();
  await fireEvent.contextMenu(beside(await open()));
  expect(screen.queryByTestId("stomp-menu")).toBeNull();
  await open();
  await fireEvent(window, new Event("resize"));
  expect(screen.queryByTestId("stomp-menu")).toBeNull();
  await open();
  await fireEvent.click(screen.getByTestId("stomp-menu-choose"));
  expect(screen.queryByTestId("stomp-menu")).toBeNull();
  expect(screen.getAllByTestId("stomp").every((s) => s.classList.contains("pick"))).toBe(true);
});
