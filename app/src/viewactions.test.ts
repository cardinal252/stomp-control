// Screen actions from the MIDI bridge (`view:live`, `view:next`…) and the MIDI strip in Live mode.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import fx from "../public/tree.json";
import LiveView from "./components/LiveView.svelte";
import MidiBridge from "./components/MidiBridge.svelte";
import * as api from "./lib/api";
import { isActionTarget, isKnownAction, parseViewAction, VIEW_ACTIONS } from "./lib/midiactions";
import { parseBridgeRules, serializeBridgeRules } from "./lib/transfer";
import { presetList } from "./lib/model";
import { store } from "./lib/store.svelte";

const setTauri = (on: boolean) => {
  if (on) (window as any).__TAURI_INTERNALS__ = {};
  else delete (window as any).__TAURI_INTERNALS__;
};

beforeEach(async () => {
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(fx))));
  vi.spyOn(api, "startTuner").mockResolvedValue(() => {});
  await store.connect("sim");
  store.bridgeRules = [];
  store.bridgeOff = [];
  store.bridgeError = "";
});
afterEach(async () => {
  cleanup();
  setTauri(false);
  await store.disconnect();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("screen action targets", () => {
  it("are actions, and only the known names are", () => {
    for (const a of VIEW_ACTIONS) {
      expect(parseViewAction(`view:${a}`)).toBe(a);
      expect(isActionTarget(`view:${a}`)).toBe(true);
      expect(isKnownAction(`view:${a}`)).toBe(true);
    }
    for (const bad of ["view:", "view:settings", "view:live=1", "live"]) expect(parseViewAction(bad)).toBeNull();
    expect(isKnownAction("view:settings")).toBe(false);
  });

  it("survive a rules file, and an unknown one is dropped", () => {
    const rules = [
      { channel: null, cc: 20, target: "view:liveToggle", min: 0, max: 100 },
      { channel: 1, cc: 5, kind: "program" as const, target: "view:next", min: 0, max: 100 },
    ];
    expect(parseBridgeRules(serializeBridgeRules(rules)).map((r) => r.target)).toEqual(["view:liveToggle", "view:next"]);
    const mixed = serializeBridgeRules([{ channel: null, cc: 1, target: "view:settings", min: 0, max: 100 }, rules[0]]);
    expect(parseBridgeRules(mixed).map((r) => r.target)).toEqual(["view:liveToggle"]);
  });
});

describe("running a screen action", () => {
  it("opens and leaves Live mode, restoring the padlock", async () => {
    store.setEditing(true);
    await store.runViewAction("view:live");
    expect(store.view).toBe("live");
    expect(store.editing).toBe(false);
    await store.runViewAction("view:live"); // already there: nothing changes
    expect(store.view).toBe("live");
    await store.runViewAction("view:main");
    expect(store.view).toBe("main");
    expect(store.editing).toBe(true);
  });

  it("toggles Live mode, also from Settings and from the tuner opened over Live", async () => {
    store.openSettings();
    await store.runViewAction("view:liveToggle");
    expect(store.view).toBe("live");
    store.openTuner();
    expect(store.view).toBe("tuner");
    await store.runViewAction("view:liveToggle");
    expect(store.view).toBe("main");
  });

  it("cycles the editor, Live mode and the tuner", async () => {
    const seen: string[] = [];
    for (let i = 0; i < 4; i++) { await store.runViewAction("view:next"); seen.push(store.view); }
    expect(seen).toEqual(["live", "tuner", "main", "live"]);
  });

  it("opens and closes the tuner, turning the pedal's tuner off on the way out", async () => {
    await store.runViewAction("view:tuner");
    expect(store.view).toBe("tuner");
    const set = vi.spyOn(store, "setValue");
    store.tree!.get("root\\settings\\tuner\\on_off")!.value = "ON";
    await store.runViewAction("view:tuner");
    expect(store.view).toBe("main");
    expect(set).toHaveBeenCalledWith("root\\settings\\tuner\\on_off", "OFF");
  });

  it("shows the song's notes in Live mode, and says so when there is no setlist", async () => {
    await store.runViewAction("view:notes");
    expect(store.view).toBe("live");
    expect(store.liveNotes).toBe(false);
    expect(store.notice).toMatch(/no active setlist/);
    const id = store.createSetlist("Gig");
    store.addToSetlist(id, presetList(store.tree!).map((p) => p.name).filter(Boolean)[0]);
    store.setActiveSetlist(id);
    await store.runViewAction("view:notes");
    expect(store.liveNotes).toBe(true);
    await store.runViewAction("view:notes");
    expect(store.liveNotes).toBe(false);
    await store.runViewAction("view:notes");
    await store.runViewAction("view:main");
    expect(store.liveNotes).toBe(false); // leaving Live mode closes the notes
  });

  it("waits while a question is open and ignores unknown targets", async () => {
    store.prompt = { preset: "x", verb: "switch", target: "y", canSave: false };
    await store.runViewAction("view:live");
    expect(store.view).toBe("main");
    store.prompt = null;
    await store.runViewAction("view:settings");
    await store.runViewAction("setlist:next");
    expect(store.view).toBe("main");
  });

  it("is run by the bridge for the pedal on screen", async () => {
    let on!: Parameters<typeof api.bridgeStart>[2];
    vi.spyOn(api, "bridgePorts").mockResolvedValue([]);
    vi.spyOn(api, "bridgeStart").mockImplementation(async (_x, _r, h) => { on = h; return () => {}; });
    vi.spyOn(api, "bridgeStop").mockResolvedValue(undefined);
    await store.startBridge();
    on.action!({ action: "view:live", value: 127, unit: "b" }); // a rule for another pedal still acts on this screen
    await vi.waitFor(() => expect(store.view).toBe("live"));
    await store.stopBridge();
  });
});

describe("the MIDI strip in Live mode", () => {
  it("is hidden in the browser and with no rules", () => {
    store.enterLive();
    render(LiveView);
    expect(screen.queryByTestId("live-midi")).toBeNull();
    cleanup();
    setTauri(true);
    render(LiveView);
    expect(screen.queryByTestId("live-midi")).toBeNull();
  });

  it("starts and stops the bridge and names the inputs it opened", async () => {
    setTauri(true);
    store.bridgeRules = [{ channel: null, cc: 20, target: "view:liveToggle", min: 0, max: 100 }];
    store.bridgeOff = ["Off port"];
    vi.spyOn(api, "bridgePorts").mockResolvedValue(["FCB1010", "Off port", "Busy"]);
    const start = vi.spyOn(api, "bridgeStart").mockImplementation(async (_x, _r, h) => { h.skipped?.(["Busy"]); return () => {}; });
    vi.spyOn(api, "bridgeStop").mockResolvedValue(undefined);
    store.enterLive();
    render(LiveView);
    const toggle = screen.getByTestId("live-midi-toggle");
    expect(screen.getByTestId("live-midi-ports").textContent).toBe("Bridge off");
    expect(toggle.textContent).toBe("Start");
    await fireEvent.click(toggle);
    await vi.waitFor(() => expect(store.bridgeOn).toBe(true));
    expect(start).toHaveBeenCalledWith(["Off port"], expect.anything(), expect.anything());
    expect(store.bridgeOpen).toEqual(["FCB1010"]);
    // the port that could not be opened is reported in the strip
    expect(screen.getByTestId("live-midi-ports").textContent).toBe("Could not open: Busy");
    store.bridgeError = "";
    await vi.waitFor(() => expect(screen.getByTestId("live-midi-ports").textContent).toBe("FCB1010"));
    expect(toggle.textContent).toBe("Stop");
    await fireEvent.click(toggle);
    await vi.waitFor(() => expect(store.bridgeOn).toBe(false));
    expect(store.bridgeOpen).toEqual([]);
    expect(screen.getByTestId("live-midi-ports").textContent).toBe("Bridge off");
  });
});

describe("the rule editor", () => {
  it("offers the screen actions, with no range or number", async () => {
    setTauri(true);
    vi.spyOn(api, "bridgePorts").mockResolvedValue(["P"]);
    vi.spyOn(api, "bluetoothMidiKind").mockResolvedValue("none");
    store.bridgeRules = [{ channel: null, cc: 1, kind: "pitchbend", target: "", min: 0, max: 100 }];
    render(MidiBridge);
    const target = screen.getByTestId("bridge-target") as HTMLSelectElement;
    expect(Array.from(target.options).filter((o) => o.value.startsWith("view:")).map((o) => o.textContent)).toContain("Screen: Live mode on/off");
    await fireEvent.change(target, { target: { value: "view:liveToggle" } });
    expect(store.bridgeRules[0]).toMatchObject({ target: "view:liveToggle", kind: undefined });
    expect(target.value).toBe("view:liveToggle");
    expect(Array.from(target.options).filter((o) => o.value === "view:liveToggle")).toHaveLength(1);
    const row = screen.getByTestId("bridge-rule");
    expect(row.querySelector('input[aria-label="Minimum percent"]')).toBeNull();
    expect(screen.queryByTestId("bridge-action-number")).toBeNull();
    const kind = screen.getByTestId("bridge-kind") as HTMLSelectElement;
    expect(Array.from(kind.options).map((o) => o.value)).toEqual(["cc", "note", "program"]);
  });
});
