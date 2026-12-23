// Live's Stomp view: a picture per block, lit or dimmed, that switches blocks only when Tap blocks is on.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { tick } from "svelte";
import fx from "../public/tree.json";
import LiveView from "./components/LiveView.svelte";
import { chainSlots } from "./lib/model";
import { store } from "./lib/store.svelte";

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
