// Live mode: keyboard gestures (page turners, Escape layers, modifiers, open prompt), the notes view and its text size,
// footswitch buttons, and the screen wake lock.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import fx from "../../public/tree.json";
import { store } from "../lib/store.svelte";
import * as api from "../lib/api";
import { currentPreset, presetList } from "../lib/model";
import { getPref } from "../lib/prefs";
import LiveView from "./LiveView.svelte";

const cur = () => currentPreset(store.tree!);
const names = () => presetList(store.tree!).map((p) => p.name).filter(Boolean);

beforeEach(async () => {
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(fx))));
  await store.connect("sim");
  store.setEditing(false);
});
afterEach(async () => {
  cleanup();
  Object.defineProperty(navigator, "wakeLock", { value: undefined, configurable: true });
  await store.disconnect(); vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear();
});

function setup(note = "") {
  const [a, b] = names();
  const id = store.createSetlist("Gig");
  store.addToSetlist(id, a);
  store.addToSetlist(id, b);
  if (note) store.setSetlistNote(id, 0, note);
  store.setActiveSetlist(id);
  return { a, b };
}

describe("Live keyboard", () => {
  it("steps presets with arrows and page keys, ignores other keys and modified arrows", async () => {
    const step = vi.spyOn(store, "stepPreset").mockResolvedValue();
    render(LiveView);
    await fireEvent.keyDown(window, { key: "ArrowRight" });
    await fireEvent.keyDown(window, { key: "PageDown" });
    await fireEvent.keyDown(window, { key: "ArrowLeft" });
    await fireEvent.keyDown(window, { key: "PageUp" });
    expect(step.mock.calls.map((c) => c[0])).toEqual([1, 1, -1, -1]);
    await fireEvent.keyDown(window, { key: "x" });
    await fireEvent.keyDown(window, { key: "ArrowRight", ctrlKey: true });
    await fireEvent.keyDown(window, { key: "ArrowRight", metaKey: true });
    await fireEvent.keyDown(window, { key: "ArrowRight", altKey: true });
    expect(step).toHaveBeenCalledTimes(4);
  });
  it("steps the setlist instead when one is active", async () => {
    setup();
    const sl = vi.spyOn(store, "stepSetlist").mockResolvedValue(undefined as never);
    const pr = vi.spyOn(store, "stepPreset").mockResolvedValue();
    render(LiveView);
    await fireEvent.keyDown(window, { key: "PageDown" });
    expect(sl).toHaveBeenCalledWith(1);
    expect(pr).not.toHaveBeenCalled();
  });
  it("does nothing while a discard prompt is open or the key was already handled", async () => {
    const step = vi.spyOn(store, "stepPreset").mockResolvedValue();
    const exit = vi.spyOn(store, "exitLive");
    render(LiveView);
    store.prompt = { preset: "x", verb: "switch", target: "y", canSave: false, live: true } as never;
    await fireEvent.keyDown(window, { key: "ArrowRight" });
    await fireEvent.keyDown(window, { key: "Escape" });
    store.prompt = null;
    const e = new KeyboardEvent("keydown", { key: "ArrowRight", cancelable: true });
    e.preventDefault();
    window.dispatchEvent(e);
    expect(step).not.toHaveBeenCalled();
    expect(exit).not.toHaveBeenCalled();
  });
  it("Escape closes the notes view first, then leaves Live", async () => {
    setup("capo 2");
    const exit = vi.spyOn(store, "exitLive").mockImplementation(() => {});
    render(LiveView);
    await fireEvent.click(screen.getByTestId("live-notes-toggle"));
    expect(screen.getByTestId("live-notes")).toBeTruthy();
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("live-notes")).toBeNull();
    expect(exit).not.toHaveBeenCalled();
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(exit).toHaveBeenCalledTimes(1);
  });
});

describe("Live notes view", () => {
  it("shows the note, a placeholder without one, steps songs, and remembers the text size within its bounds", async () => {
    const { a, b } = setup("capo 2");
    await store.selectPreset(a);
    render(LiveView);
    await fireEvent.click(screen.getByTestId("live-notes-toggle"));
    expect(screen.getByTestId("live-notes-text").textContent).toBe("capo 2");
    expect(screen.getByTestId("live-notes-toggle").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("live-controls").getAttribute("aria-pressed")).toBe("false");
    const sheet = screen.getByTestId("live-notes-text");
    const px = () => sheet.style.fontSize;
    expect(px()).toBe("24px");
    const smaller = screen.getByTestId("live-notes-smaller") as HTMLButtonElement;
    const larger = screen.getByTestId("live-notes-larger") as HTMLButtonElement;
    for (let i = 0; i < 6; i++) await fireEvent.click(larger);
    expect(px()).toBe("60px");
    expect(larger.disabled).toBe(true);
    expect(getPref("stomp.liveNotesSize")).toBe("6");
    for (let i = 0; i < 8; i++) await fireEvent.click(smaller);
    expect(px()).toBe("16px");
    expect(smaller.disabled).toBe(true);
    expect(getPref("stomp.liveNotesSize")).toBe("0");
    await fireEvent.click(screen.getByTestId("live-notes-next"));
    await waitFor(() => expect(cur()).toBe(b));
    expect(screen.getByTestId("live-notes-text").textContent).toBe("No notes for this song.");
    await fireEvent.click(screen.getByTestId("live-notes-prev"));
    await waitFor(() => expect(cur()).toBe(a));
  });
  it("starts from the size remembered, clamped to the available sizes", async () => {
    setup("n");
    localStorage.setItem("stomp.liveNotesSize", "99");
    render(LiveView);
    await fireEvent.click(screen.getByTestId("live-notes-toggle"));
    expect(screen.getByTestId("live-notes-text").style.fontSize).toBe("60px");
  });
  it("names a preset that is not in the setlist", async () => {
    const [a, b, c] = names();
    const id = store.createSetlist("Short");
    store.addToSetlist(id, a);
    store.setActiveSetlist(id);
    await store.selectPreset(c ?? b);
    render(LiveView);
    expect(screen.getByTestId("live-sl-pos").textContent).toBe("1 song");
    expect(screen.getByTestId("live-sl-note").textContent).toBe("This preset is not in the setlist");
    await fireEvent.click(screen.getByTestId("live-notes-toggle"));
    expect(screen.getByTestId("live-notes").textContent).toMatch(/not in the setlist/);
  });
  it("hides the Notes button without a setlist", () => {
    render(LiveView);
    expect(screen.queryByTestId("live-notes-toggle")).toBeNull();
    expect(screen.getByTestId("live-caption")).toBeTruthy();
  });
});

describe("Live controls", () => {
  it("footswitch buttons switch presets, the active one is pressed, and empty ones are disabled", async () => {
    render(LiveView);
    const fs = screen.getAllByTestId("live-fs") as HTMLButtonElement[];
    expect(fs).toHaveLength(3);
    const active = fs.find((b) => b.getAttribute("aria-pressed") === "true");
    expect(active?.textContent).toMatch(/Active/);
    const other = fs.find((b) => b !== active && !b.disabled);
    if (other) {
      const target = other.querySelector(".name")!.textContent!;
      await fireEvent.click(other);
      await waitFor(() => expect(cur()).toBe(target));
    }
  });
  it("the setlist picker switches to another list and back to none", async () => {
    setup();
    store.createSetlist("Other");
    store.setActiveSetlist(store.setlists.lists[0].id);
    render(LiveView);
    const pick = screen.getByTestId("live-sl-pick") as HTMLSelectElement;
    await fireEvent.change(pick, { target: { value: store.setlists.lists[1].id } });
    expect(store.activeSetlist?.name).toBe("Other");
    await fireEvent.change(pick, { target: { value: "" } });
    expect(store.activeSetlist).toBeNull();
  });
  it("prev/next buttons step presets without a setlist", async () => {
    const step = vi.spyOn(store, "stepPreset").mockResolvedValue();
    render(LiveView);
    await fireEvent.click(screen.getByTestId("live-prev"));
    await fireEvent.click(screen.getByTestId("live-next"));
    expect(step.mock.calls.map((c) => c[0])).toEqual([-1, 1]);
  });
});

describe("Live wake lock", () => {
  const lockWith = (request: () => Promise<{ release(): Promise<void> }>) => Object.defineProperty(navigator, "wakeLock", { value: { request }, configurable: true });
  it("holds the screen awake and releases it when leaving", async () => {
    const release = vi.fn(async () => {});
    const request = vi.fn(async () => ({ release }));
    lockWith(request);
    const r = render(LiveView);
    await waitFor(() => expect(request).toHaveBeenCalledWith("screen"));
    await Promise.resolve();
    r.unmount();
    await waitFor(() => expect(release).toHaveBeenCalled());
  });
  it("releases a lock granted after the view is gone", async () => {
    let grant!: (l: { release(): Promise<void> }) => void;
    const release = vi.fn(async () => {});
    lockWith(() => new Promise((res) => { grant = res; }));
    render(LiveView).unmount();
    grant({ release });
    await waitFor(() => expect(release).toHaveBeenCalled());
  });
  it("carries on when the lock is refused", async () => {
    const request = vi.fn(async () => { throw new Error("denied"); });
    lockWith(request);
    const r = render(LiveView);
    await waitFor(() => expect(request).toHaveBeenCalled());
    expect(() => r.unmount()).not.toThrow();
  });
});

describe("Live and the MIDI bridge", () => {
  it("tells the backend the lock is Live's, so the bridge keeps writing, and leaving gives the padlock back", () => {
    const set = vi.spyOn(api, "setEditing").mockResolvedValue();
    store.enterLive();
    expect(set).toHaveBeenLastCalledWith(false, true);
    // Controls, Stomp and Notes are all Live: moving between them leaves the lock alone
    store.setLiveStomp(true); store.liveNotes = true; store.liveNotes = false; store.setLiveStomp(false);
    expect(set).toHaveBeenCalledTimes(1);
    store.exitLive();
    expect(set).toHaveBeenLastCalledWith(false, false);
  });
});

describe("Live block taps", () => {
  const blockState = () => store.tree && screen.getAllByTestId(/^live-block-/).map((b) => b.getAttribute("aria-pressed"));
  it("need no mode: every pill is a button, and showing them writes nothing", async () => {
    const before = store.rev;
    store.enterLive();
    render(LiveView);
    expect(screen.queryByTestId("live-tap-blocks")).toBeNull();
    const pills = screen.getAllByTestId(/^live-block-/);
    expect(pills.length).toBeGreaterThan(0);
    expect(pills.every((p) => p.tagName === "BUTTON")).toBe(true);
    expect(store.rev).toBe(before);
  });
  it("switch one block on or off while editing stays locked, and nothing else", async () => {
    store.enterLive();
    expect(store.editing).toBe(false);
    render(LiveView);
    const before = blockState()!;
    await fireEvent.click(screen.getByTestId("live-block-0"));
    await waitFor(() => expect(blockState()![0]).not.toBe(before[0]));
    expect(blockState()!.slice(1)).toEqual(before.slice(1));
    // other writes stay locked, and the exemption does not linger
    const g = "root\\app\\output\\vol";
    const v = store.tree!.get(g)!.value;
    store.setValue(g, 10);
    expect(store.tree!.get(g)!.value).toBe(v);
    expect(store.editing).toBe(false);
  });
  it("use the backend's own Live command, not the one its editing lock refuses", async () => {
    const api = await import("../lib/api");
    const plain = vi.spyOn(api, "writeValue").mockRejectedValue(new Error("editing is not enabled"));
    const live = vi.spyOn(api, "writeLiveBlock").mockImplementation(async (path, value) => [{ path, value }]);
    store.enterLive();
    store.toggleLiveBlock("root\\app\\gate");
    await waitFor(() => expect(live).toHaveBeenCalledWith("root\\app\\gate\\on_off", expect.stringMatching(/^(ON|OFF)$/)));
    expect(plain).not.toHaveBeenCalled();
    expect(store.writeError).toBeFalsy();
  });
  it("do nothing outside Live", () => {
    const before = store.rev;
    store.toggleLiveBlock("root\\app\\gate");
    expect(store.rev).toBe(before);
  });
});

describe("Live footswitch colour", () => {
  it("lights the active footswitch in the preset's own LED colour, with dark text on a light one", async () => {
    const { presetColor, PRESET_COLOR } = await import("../lib/live");
    const node = store.tree!.get(PRESET_COLOR);
    expect(node).toBeTruthy();
    node!.value = "00AA00";
    expect(presetColor(store.tree!)).toEqual({ bg: "#00aa00", dark: true });
    node!.value = "2040C0";
    expect(presetColor(store.tree!)).toEqual({ bg: "#2040c0", dark: false });
    node!.value = "FFFF00";
    expect(presetColor(store.tree!)?.dark).toBe(true);
    for (const off of ["000000", "red", "", 12]) { node!.value = off; expect(presetColor(store.tree!)).toBeNull(); }
    node!.value = "2040C0";
    store.rev++;
    render(LiveView);
    const sw = screen.getAllByTestId("live-fs")[0].parentElement!;
    expect(sw.style.getPropertyValue("--led")).toBe("#2040c0");
    expect(sw.classList.contains("led-dark")).toBe(false);
    node!.value = "FFFF00";
    store.rev++;
    await waitFor(() => expect(sw.style.getPropertyValue("--led")).toBe("#ffff00"));
    expect(sw.classList.contains("led-dark")).toBe(true);
    node!.value = "000000"; // the LED off: the theme's accent
    store.rev++;
    await waitFor(() => expect(sw.style.getPropertyValue("--led")).toBe(""));
  });
});
