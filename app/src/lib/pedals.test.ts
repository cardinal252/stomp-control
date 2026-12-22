// Several pedals: each has its own store; the one on screen is `store`, and the MIDI bridge sends each pedal its own changes.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fx from "../../public/tree.json";
import * as api from "./api";
import * as mod from "./store.svelte";
import { MAX_PEDALS, pedals } from "./store.svelte";

const GATE = "root\\app\\gate\\threshold";
const first = mod.store;
const value = (s: mod.AppStore) => s.tree!.get(GATE)!.value;

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(fx))));
  await first.connect("sim");
});
afterEach(async () => {
  for (const p of [...pedals.list]) if (p !== first) { p.dirty = false; p.busy = false; await pedals.remove(p.unit); }
  pedals.activate("a");
  await first.disconnect();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("pedals", () => {
  it("goes back from an added pedal's connect screen, dropping the empty slot", async () => {
    expect(pedals.backTo).toBeNull(); // one pedal: nowhere to go back to
    const b = pedals.add()!;
    expect(pedals.backTo).toBe(first);
    await pedals.back();
    expect(mod.store).toBe(first);
    expect(pedals.list).toEqual([first]);
    expect(first.status).toBe("connected");
  });

  it("goes back to the pedal shown before, and keeps a slot that had a pedal", async () => {
    const b = pedals.add()!;
    await b.connect("sim");
    const c = pedals.add()!;
    pedals.activate("b");
    pedals.activate("c");
    expect(pedals.backTo).toBe(b);
    await pedals.back();
    expect(mod.store).toBe(b);
    expect(pedals.list).not.toContain(c);
    // b loses its pedal: Back shows the other pedal but keeps b's slot to reconnect
    await b.disconnect();
    expect(b.wasConnected).toBe(true);
    await pedals.back();
    expect(mod.store).not.toBe(b);
    expect(pedals.list).toContain(b);
  });

  it("does not go back from a connected pedal or while connecting", async () => {
    const b = pedals.add()!;
    pedals.activate("a");
    await pedals.back(); // the pedal on screen is connected: nothing happens
    expect(mod.store).toBe(first);
    pedals.activate("b");
    b.status = "connecting";
    await pedals.back();
    expect(mod.store).toBe(b);
    b.status = "idle";
  });

  it("adds a pedal with its own state and puts it on screen", async () => {
    const b = pedals.add()!;
    expect(b.unit).toBe("b");
    expect(pedals.active).toBe("b");
    expect(mod.store).toBe(b);
    expect(b.status).toBe("idle");
    expect(first.status).toBe("connected");
    await b.connect("sim");
    expect(b.tree).not.toBe(first.tree);
    pedals.activate("a");
    expect(mod.store).toBe(first);
    expect(api.currentUnit()).toBe("a");
  });

  it("runs each store's calls for its own pedal", async () => {
    const b = pedals.add()!;
    await b.connect("sim");
    pedals.activate("a"); // b is in the background
    const seen: string[] = [];
    vi.spyOn(api, "selectPreset").mockImplementation(async () => { seen.push(api.currentUnit()); return []; });
    const current = first.tree!.get("root\\app\\preset")!.value;
    const name = (first.tree!.get("root\\presets")!.value as string[]).find((n) => n && n !== current)!;
    await b.selectPreset(name);
    await first.selectPreset(name);
    expect(seen).toEqual(["b", "a"]);
  });

  it("numbers two pedals that would otherwise read the same", async () => {
    const b = pedals.add()!;
    await b.connect("sim");
    expect(pedals.label(first)).toBe(`${first.name} (pedal 1)`);
    expect(pedals.label(b)).toBe(`${b.name} (pedal 2)`);
    first.nickname = "Board";
    expect(pedals.label(first)).toBe("Board");
    expect(pedals.label(b)).toBe(b.name);
    first.nickname = "";
  });

  it("stops at the most pedals the backend takes", () => {
    while (pedals.add());
    expect(pedals.list).toHaveLength(MAX_PEDALS);
    expect(pedals.list.map((p) => p.unit)).toEqual(["a", "b", "c", "d", "e", "f", "g", "h"]);
    expect(pedals.canAdd).toBe(false);
  });

  it("does not switch pedal while a preset operation runs on screen", () => {
    pedals.add();
    mod.store.busy = true;
    pedals.activate("a");
    expect(pedals.active).toBe("b");
    expect(mod.store.notice).toMatch(/finish/);
    mod.store.busy = false;
  });

  it("removes a pedal on screen, keeps the last one, and asks about unsaved edits first", async () => {
    const b = pedals.add()!;
    await b.connect("sim");
    const off = vi.spyOn(api, "disconnect");
    b.dirty = true;
    pedals.activate("a");
    const going = pedals.remove("b");
    expect(mod.store).toBe(b); // shown so the question is about the pedal you can see
    await vi.waitFor(() => expect(b.prompt).not.toBeNull());
    b.answerPrompt("cancel");
    expect(await going).toBe(false);
    expect(pedals.list).toHaveLength(2);
    b.dirty = false;
    expect(await pedals.remove("b")).toBe(true);
    expect(off).toHaveBeenCalled();
    expect(pedals.list).toEqual([first]);
    expect(mod.store).toBe(first);
    expect(first.status).toBe("connected");
  });

  it("brings the appearance chosen on another pedal's screen back with it", () => {
    const b = pedals.add()!;
    b.setTheme(first.theme === "light" ? "dark" : "light");
    pedals.activate("a");
    expect(first.theme).toBe(b.theme);
  });

  it("sends a bridge change or setlist step to the pedal its rule names", async () => {
    const b = pedals.add()!;
    await b.connect("sim");
    pedals.activate("a");
    let on!: Parameters<typeof api.bridgeStart>[2];
    vi.spyOn(api, "bridgeStart").mockImplementation(async (_p, _r, h) => { on = h; return () => {}; });
    vi.spyOn(api, "bridgeStop").mockResolvedValue();
    await first.startBridge();
    const before = value(first);
    on.change([{ path: GATE, value: -33 }], "b");
    expect(value(b)).toBe(-33);
    expect(value(first)).toBe(before);
    on.change([{ path: GATE, value: -21 }], "a");
    expect(value(first)).toBe(-21);
    on.change([{ path: GATE, value: -5 }], "zz"); // a pedal with no slot: nothing happens
    const runB = vi.spyOn(b, "runSetlistAction").mockResolvedValue();
    const runA = vi.spyOn(first, "runSetlistAction").mockResolvedValue();
    on.action?.({ action: "setlist:next", value: 127, unit: "b" });
    await vi.waitFor(() => expect(runB).toHaveBeenCalledWith("setlist:next", 127));
    expect(runA).not.toHaveBeenCalled();
    // closing one pedal leaves the bridge running for the others
    await pedals.remove("b");
    expect(first.bridgeOn).toBe(true);
    await first.stopBridge();
  });
});
