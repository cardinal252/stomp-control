// Effect templates recalled by a MIDI bridge rule (`effect:<id>@<block>`), a development feature.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import fx from "../public/tree.json";
import MidiBridge from "./components/MidiBridge.svelte";
import * as api from "./lib/api";
import { displayChain } from "./lib/chain";
import { effectTarget, isActionTarget, isKnownAction, parseEffectAction } from "./lib/midiactions";
import { currentPreset, presetList } from "./lib/model";
import { parseBridgeRules, serializeBridgeRules } from "./lib/transfer";
import { store } from "./lib/store.svelte";

const DELAY = "root\\app\\delay", DELAY2 = "root\\app\\delay2";
const MIX = `${DELAY}\\mix`;
const val = (p: string) => store.tree!.get(p)!.value;
const settle = () => new Promise((r) => setTimeout(r, 150));
let fire: (action: string) => void;

/** A template of Delay with its mix at 42, with the preset put back as stored. */
async function template(): Promise<string> {
  const before = val(MIX);
  store.setValue(MIX, 42);
  await vi.waitFor(() => expect(store.isPending(MIX)).toBe(false));
  const id = store.saveTemplate(DELAY, "Slapback")!.id;
  await store.undo();
  expect(val(MIX)).toBe(before);
  expect(store.dirty).toBe(false);
  store.notice = "";
  return id;
}

beforeEach(async () => {
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(fx))));
  await store.connect("sim");
  store.setEditing(true);
  store.templates = [];
  store.bridgeRules = [];
  store.setDevMode(true);
  vi.spyOn(api, "bridgeStop").mockResolvedValue(undefined);
  vi.spyOn(api, "bridgePorts").mockResolvedValue(["USB MIDI"]);
  vi.spyOn(api, "bridgeStart").mockImplementation(async (_x, _r, on) => { fire = (action) => on.action!({ action, value: 127 }); return () => {}; });
  await store.startBridge();
});
afterEach(async () => {
  cleanup();
  delete (window as any).__TAURI_INTERNALS__;
  await store.stopBridge();
  store.setDevMode(false);
  store.templates = [];
  store.bridgeRules = [];
  await store.disconnect();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("effect targets", () => {
  it("name a template and a block, and nothing else passes", () => {
    const target = effectTarget("mb1x2abc", DELAY2);
    expect(parseEffectAction(target)).toEqual({ id: "mb1x2abc", block: DELAY2 });
    expect(isActionTarget(target)).toBe(true);
    expect(isKnownAction(target)).toBe(true);
    for (const bad of ["effect:", "effect:abc", `effect:@${DELAY}`, "effect:abc@root\\settings\\wifi", `effect:abc@${MIX}`, `effect:a b@${DELAY}`]) {
      expect(parseEffectAction(bad), bad).toBeNull();
      expect(isKnownAction(bad), bad).toBe(false);
    }
  });
  it("travel in a rules file for a press, not for a position", () => {
    const rule = { channel: 1, cc: 5, kind: "program" as const, target: effectTarget("abc", DELAY), min: 0, max: 100 };
    expect(parseBridgeRules(serializeBridgeRules([rule, { ...rule, kind: "pressure" }]))).toEqual([rule]);
  });
});

describe("recalling over MIDI", () => {
  it("changes the block without marking the preset edited or adding an undo step", async () => {
    const id = await template();
    const undo = store.canUndo;
    fire(effectTarget(id, DELAY));
    await vi.waitFor(() => expect(val(MIX)).toBe(42));
    await settle();
    expect(store.dirty).toBe(false);
    expect(store.canUndo).toBe(undo);
    expect(store.notice).toBe("");
  });
  it("leaves the edits already made, and their undo, as they were", async () => {
    const id = await template();
    const level = "root\\app\\reverb\\mix", was = val(level);
    store.setValue(level, was === 0.3 ? 0.4 : 0.3);
    await vi.waitFor(() => expect(store.isPending(level)).toBe(false));
    fire(effectTarget(id, DELAY));
    await vi.waitFor(() => expect(val(MIX)).toBe(42));
    await settle();
    expect(store.dirty).toBe(true);
    await store.undo();
    expect(val(level)).toBe(was);
    expect(val(MIX)).toBe(42);
  });
  it("lets the next preset be chosen without a question", async () => {
    const id = await template();
    fire(effectTarget(id, DELAY));
    await vi.waitFor(() => expect(val(MIX)).toBe(42));
    await settle();
    const other = presetList(store.tree!).map((p) => p.name).find((n) => n && n !== currentPreset(store.tree!))!;
    await store.selectPreset(other);
    expect(store.prompt).toBeNull();
    expect(currentPreset(store.tree!)).toBe(other);
  });
  it.each([
    ["Development features is off", () => store.setDevMode(false), /development feature/],
    ["editing is locked", () => store.setEditing(false), /recall effect templates/],
    ["the template was deleted", () => { store.templates = []; }, /no longer here/],
  ])("writes nothing and says why when %s", async (_name, prepare, why) => {
    const id = await template(), before = val(MIX);
    prepare();
    const write = vi.spyOn(api, "writeValue");
    fire(effectTarget(id, DELAY));
    await settle();
    expect(store.notice).toMatch(why);
    expect(write).not.toHaveBeenCalled();
    expect(val(MIX)).toBe(before);
  });
  it("works in Live mode, which locks editing, through the one narrow command", async () => {
    const id = await template();
    store.enterLive();
    expect(store.editing).toBe(false);
    const narrow = vi.spyOn(api, "recallLiveEffect");
    fire(effectTarget(id, DELAY));
    await vi.waitFor(() => expect(val(MIX)).toBe(42));
    await settle();
    expect(narrow).toHaveBeenCalledWith(DELAY, [], [[MIX, 42]]);
    expect(store.editing).toBe(false);
    expect(store.dirty).toBe(false);
    expect(store.notice).toBe("");
    fire(effectTarget(id, DELAY)); // already matches: nothing to send
    await settle();
    expect(narrow).toHaveBeenCalledTimes(1);
    store.exitLive();
  });
  it.each(["usb", "ble", "wifi"] as const)("works in Live mode on a real pedal over %s", async (source) => {
    const id = await template();
    store.enterLive();
    store.source = source;
    const narrow = vi.spyOn(api, "recallLiveEffect"), write = vi.spyOn(api, "writeValue");
    fire(effectTarget(id, DELAY));
    await vi.waitFor(() => expect(val(MIX)).toBe(42));
    await settle();
    expect(narrow).toHaveBeenCalledExactlyOnceWith(DELAY, [], [[MIX, 42]]);
    expect(write).not.toHaveBeenCalled(); // Live's lock stays closed to everything else
    expect(store.editing).toBe(false);
    expect(store.notice).toBe("");
    store.source = "sim";
    store.exitLive();
  });
  it("shows what a recall in Live did change when part of it failed", async () => {
    const id = await template();
    store.enterLive();
    vi.spyOn(api, "recallLiveEffect").mockResolvedValue({ changes: [{ path: MIX, value: 42 }], error: "link lost" });
    fire(effectTarget(id, DELAY));
    await vi.waitFor(() => expect(store.notice).toMatch(/stopped early/));
    expect(val(MIX)).toBe(42);
    expect(store.writeError).toBe("link lost");
    store.exitLive();
  });
  it("writes nothing to a block outside the chain, or of another kind", async () => {
    const id = await template();
    const slots = displayChain(store.tree!)!.slots;
    const write = vi.spyOn(api, "writeValue");
    expect(slots).not.toContain(DELAY2);
    fire(effectTarget(id, DELAY2));
    await settle();
    expect(store.notice).toMatch(/Delay 2 is not in this preset's chain/);
    fire(effectTarget(id, slots.find((s) => s && s !== DELAY)!));
    await settle();
    expect(store.notice).toMatch(/is for a Delay/);
    expect(write).not.toHaveBeenCalled();
  });
});

describe("one press for several templates", () => {
  const AMP = "root\\app\\amp", GAIN = `${AMP}\\gain`, MODEL = `${AMP}\\model`;
  /** An amp template with another capture and gain, with the preset put back as stored. */
  async function ampTemplate() {
    const was = { model: String(val(MODEL)), gain: val(GAIN) };
    const model = (store.tree!.get("root\\nam_amp")!.value as string[]).find((n) => n && n !== was.model)!;
    await store.selectModel(MODEL, model);
    store.setValue(GAIN, -3);
    await vi.waitFor(() => expect(store.isPending(GAIN)).toBe(false));
    const id = store.saveTemplate(AMP, "Lead")!.id;
    while (store.canUndo) await store.undo();
    expect([val(MODEL), val(GAIN)]).toEqual([was.model, was.gain]);
    store.notice = "";
    return { id, model };
  }
  it.each(["the editor", "Live mode"])("changes the amp's capture and another block together, in %s", async (where) => {
    const delay = await template(), amp = await ampTemplate();
    if (where === "Live mode") store.enterLive();
    const narrow = vi.spyOn(api, "recallLiveEffect");
    fire(effectTarget(amp.id, AMP)); // as the bridge reports them: both at once, in the order of the rules
    fire(effectTarget(delay, DELAY));
    await vi.waitFor(() => expect(val(MIX)).toBe(42));
    await settle();
    expect([val(MODEL), val(GAIN)]).toEqual([amp.model, -3]);
    expect(store.dirty).toBe(false);
    expect(store.canUndo).toBe(false);
    expect(store.notice).toBe("");
    expect(narrow.mock.calls.map((c) => c[0])).toEqual(where === "Live mode" ? [AMP, DELAY] : []);
    if (where === "Live mode") store.exitLive();
  });
  it("still recalls the rest when one block is not in the preset, and says which", async () => {
    const delay = await template();
    fire(effectTarget(delay, DELAY2));
    fire(effectTarget(delay, DELAY));
    await vi.waitFor(() => expect(val(MIX)).toBe(42));
    await settle();
    expect(store.notice).toMatch(/Delay 2 is not in this preset's chain/);
  });
});

describe("the rule's menu", () => {
  const options = () => Array.from((screen.getByTestId("bridge-target") as HTMLSelectElement).options).filter((o) => o.value.startsWith("effect:"));
  beforeEach(() => { (window as any).__TAURI_INTERNALS__ = {}; });

  it("offers each template once per block of its kind, with no range", async () => {
    const id = await template();
    store.bridgeRules = [{ channel: null, cc: 20, kind: "pitchbend", target: "", min: 0, max: 100 }];
    render(MidiBridge);
    expect(options().map((o) => o.textContent)).toEqual(["Recall “Slapback” on Delay", "Recall “Slapback” on Delay 2 (not in this preset)"]);
    await fireEvent.change(screen.getByTestId("bridge-target"), { target: { value: effectTarget(id, DELAY2) } });
    expect(store.bridgeRules[0]).toMatchObject({ target: effectTarget(id, DELAY2), kind: undefined });
    expect(screen.queryByLabelText("Minimum percent")).toBeNull();
    expect(Array.from((screen.getByTestId("bridge-kind") as HTMLSelectElement).options).map((o) => o.value)).toEqual(["cc", "note", "program"]);
    expect(screen.getByTestId("bridge-effect-note")).toBeTruthy();
  });
  it("adds a rule for the same press right after, and keeps learning the rule it was learning", async () => {
    const id = await template();
    const rule = { channel: 3, cc: 7, kind: "program" as const, target: effectTarget(id, DELAY), min: 0, max: 100, unit: "b" };
    const last = { channel: null, cc: 1, target: MIX, min: 0, max: 100 };
    store.bridgeRules = [rule, last];
    store.bridgeLearn = 1;
    render(MidiBridge);
    expect(screen.getAllByTestId("bridge-same-press")).toHaveLength(1); // only on a rule that recalls a template
    await fireEvent.click(screen.getByTestId("bridge-same-press"));
    expect(store.bridgeRules).toHaveLength(3);
    expect(store.bridgeRules[1]).toMatchObject({ channel: 3, cc: 7, kind: "program", target: "", unit: "b" });
    expect(store.bridgeRules[2]).toMatchObject(last);
    expect(store.bridgeLearn).toBe(2);
    store.bridgeLearn = null;
    expect((screen.getAllByTestId("bridge-kind")[1] as HTMLSelectElement).value).toBe("program");
    await fireEvent.change(screen.getAllByTestId("bridge-target")[1], { target: { value: effectTarget(id, DELAY2) } });
    expect(store.bridgeRules[1]).toMatchObject({ kind: "program", target: effectTarget(id, DELAY2) });
  });
  it("hides them without Development features, but still names a rule that has one", async () => {
    const id = await template();
    store.setDevMode(false);
    store.bridgeRules = [{ channel: null, cc: 20, target: "", min: 0, max: 100 }];
    render(MidiBridge);
    expect(options()).toHaveLength(0);
    expect(screen.queryByTestId("bridge-effect-note")).toBeNull();
    cleanup();
    store.bridgeRules = [{ channel: null, cc: 20, target: effectTarget(id, DELAY), min: 0, max: 100 }];
    render(MidiBridge);
    expect(options().map((o) => o.textContent)).toEqual(["Recall “Slapback” on Delay"]);
    store.templates = [];
    await vi.waitFor(() => expect(options().map((o) => o.textContent)).toEqual(["An effect template that is no longer here"]));
  });
});
