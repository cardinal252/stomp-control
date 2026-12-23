// Live's Stomp view: a picture per block, lit or dimmed, that switches blocks only when Tap blocks is on.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { tick } from "svelte";
import fx from "../public/tree.json";
import LiveView from "./components/LiveView.svelte";
import { setlistsKey } from "./lib/library";
import { chainSlots, currentPreset, presetList } from "./lib/model";
import { loadStompHidden } from "./lib/prefs";
import { store } from "./lib/store.svelte";

const AMP = "root\\app\\amp";
const here = () => currentPreset(store.tree!);
const pedal = () => setlistsKey(store.unitKey, store.name);

beforeEach(async () => {
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(fx))));
  await store.connect("sim");
  store.setLiveStomp(false);
  store.setLiveBlockToggle(false);
  store.enterLive();
});
afterEach(async () => { cleanup(); store.setLiveStomp(false); store.setLiveBlockToggle(false); await store.disconnect(); vi.unstubAllGlobals(); localStorage.clear(); });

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

it("lights what is on, follows the pedal, and switches a block only with Tap blocks on", async () => {
  store.setLiveStomp(true);
  render(LiveView);
  const amp = () => screen.getAllByTestId("stomp").find((s) => s.dataset.path === "root\\app\\amp")!;
  const lit = () => amp().classList.contains("on");
  store.tree!.get("root\\app\\amp\\on_off")!.value = "OFF"; // as a change read from the pedal does
  store.rev++;
  await tick();
  expect(lit()).toBe(false);
  expect(amp().textContent).toContain("Bypassed");
  await fireEvent.click(amp());
  expect(lit()).toBe(false);
  await fireEvent.click(screen.getByTestId("live-tap-blocks"));
  expect(amp().getAttribute("aria-pressed")).toBe("false");
  await fireEvent.click(amp());
  await waitFor(() => expect(lit()).toBe(true));
  expect(store.editing).toBe(false);
});

it("leaves out the blocks not chosen, remembers them, and switches nothing while choosing", async () => {
  store.setLiveStomp(true);
  store.setLiveBlockToggle(true);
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
