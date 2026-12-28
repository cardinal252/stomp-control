// Setlist actions on MIDI bridge rules: the target format, running each action through the store, the bridge
// running fired actions one after another, and rule files keeping only actions this app knows.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fx from "../../public/tree.json";
import * as api from "./api";
import { store } from "./store.svelte";
import { currentPreset, presetList } from "./model";
import { actionTarget, isActionTarget, isKnownAction, MODEL_AMP, parseAction, pickedModel, SETLIST_ACTIONS } from "./midiactions";
import { parseBridgeRules } from "./transfer";

describe("action targets", () => {
  it("reads and writes every action, with numbers in range only", () => {
    for (const a of SETLIST_ACTIONS) {
      const target = actionTarget(a, 3);
      expect(isActionTarget(target)).toBe(true);
      expect(parseAction(target)?.action).toBe(a);
    }
    expect(parseAction("setlist:song=12")).toEqual({ action: "song", n: 12 });
    expect(actionTarget("song", 999)).toBe("setlist:song=200");
    expect(actionTarget("list", 0)).toBe("setlist:list=1");
    expect(actionTarget("list", null)).toBe("setlist:list=1");
    expect(actionTarget("next", 4)).toBe("setlist:next");
    for (const bad of ["setlist:song", "setlist:song=0", "setlist:list=51", "setlist:next=2", "setlist:dance", "setlist:song=1x", "root\\app\\reverb\\mix", ""]) {
      expect(parseAction(bad), bad).toBeNull();
    }
    expect(isActionTarget("root\\app\\reverb\\mix")).toBe(false);
  });

  it("keeps known actions from a rules file and drops unknown ones or ones listening for a position", () => {
    const rules = [
      { channel: 1, cc: 80, target: "setlist:next", min: 0, max: 100 },
      { channel: null, cc: 4, kind: "program", target: "setlist:song=5", min: 0, max: 100 },
      { channel: null, cc: 60, kind: "note", target: "setlist:prev", min: 0, max: 100 },
      { channel: null, cc: 1, target: "setlist:dance", min: 0, max: 100 },
      { channel: null, cc: 1, kind: "pitchbend", target: "setlist:next", min: 0, max: 100 },
      { channel: null, cc: 1, kind: "program", target: "root\\app\\reverb\\mix", min: 0, max: 100 },
    ];
    const got = parseBridgeRules(JSON.stringify({ format: "stompstation-bridge-rules", version: 1, rules }));
    expect(got.map((r) => r.target)).toEqual(["setlist:next", "setlist:song=5", "setlist:prev"]);
    expect(got[1].kind).toBe("program");
  });
});

describe("the amp capture a CC value chooses", () => {
  const slots = ["A", "", "B", "C", ""];
  it("reads 1-60 as the slot, 61 as next and 62 as previous", () => {
    expect(pickedModel(slots, "A", 3)).toBe("B");
    for (const none of [0, 2, 5, 6, 60, 63, 127]) expect(pickedModel(slots, "A", none), String(none)).toBeNull();
    expect(pickedModel(slots, "A", 61)).toBe("B"); // the empty slot is skipped
    expect(pickedModel(slots, "C", 61)).toBe("A"); // round the end
    expect(pickedModel(slots, "A", 62)).toBe("C");
    expect(pickedModel(slots, "gone", 61)).toBe("A");
    expect(pickedModel(slots, "gone", 62)).toBe("C");
    expect(pickedModel(["", ""], "", 61)).toBeNull();
  });
  it("is a known action that listens for a CC only", () => {
    expect(isKnownAction(MODEL_AMP)).toBe(true);
    expect(isKnownAction("model:drive")).toBe(false);
    const rules = [undefined, "note", "program"].map((kind) => ({ channel: null, cc: 30, kind, target: MODEL_AMP, min: 0, max: 100 }));
    expect(parseBridgeRules(JSON.stringify({ format: "stompstation-bridge-rules", version: 1, rules }))).toHaveLength(1);
  });
});

describe("choosing the amp capture over the bridge", () => {
  const AMP = "root\\app\\amp\\model";
  const slots = () => store.tree!.get("root\\nam_amp")!.value as string[];
  const now = () => store.tree!.get(AMP)!.value;
  let fire: (value: number) => void;
  let settle: () => Promise<void>;
  beforeEach(async () => {
    localStorage.clear();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(fx))));
    await store.connect("sim");
    store.setEditing(true);
    store.notice = "";
    vi.spyOn(api, "bridgeStop").mockResolvedValue(undefined);
    vi.spyOn(api, "bridgeStart").mockImplementation(async (_x, _r, on) => { fire = (value) => on.action!({ action: MODEL_AMP, value }); return () => {}; });
    settle = () => new Promise((r) => setTimeout(r, 30));
    await store.startBridge();
  });
  afterEach(async () => { await store.stopBridge(); await store.disconnect(); vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear(); });

  it("loads the slot, steps on and back, and leaves the preset unmarked with no undo step", async () => {
    fire(3); await settle();
    expect(now()).toBe(slots()[2]);
    fire(61); await settle();
    expect(now()).toBe(slots()[3]);
    fire(62); await settle();
    expect(now()).toBe(slots()[2]);
    expect(store.dirty).toBe(false);
    expect(store.canUndo).toBe(false);
  });
  it("loads only the capture a sweep stops on", async () => {
    const select = vi.spyOn(api, "selectModel");
    for (const v of [1, 2, 3, 4, 5]) fire(v);
    await settle();
    expect(now()).toBe(slots()[4]);
    expect(select).toHaveBeenCalledTimes(1);
    for (const v of [1, 61, 61]) fire(v); // steps are never dropped
    await settle();
    expect(now()).toBe(slots()[2]);
  });
  it("works in Live mode, which locks editing, and leaves the lock as it was", async () => {
    store.enterLive();
    expect(store.editing).toBe(false);
    const locked = vi.spyOn(api, "selectModel"), open = vi.spyOn(api, "selectLiveAmp");
    fire(4); await settle();
    expect(now()).toBe(slots()[3]);
    expect(open).toHaveBeenCalledWith(AMP, slots()[3]);
    expect(store.editing).toBe(false);
    expect(store.dirty).toBe(false);
    // an ordinary model choice stays locked in Live
    locked.mockClear();
    await store.selectModel(AMP, slots()[0]);
    expect(now()).toBe(slots()[3]);
    expect(locked).not.toHaveBeenCalled();
    store.exitLive();
  });
  it("says when the slot is empty, and changes nothing while editing is locked", async () => {
    const before = now();
    fire(slots().indexOf("") + 1); await settle();
    expect(store.notice).toContain("There is no capture in slot");
    store.setEditing(false);
    fire(3); await settle();
    expect(now()).toBe(before);
  });
});

describe("running setlist actions", () => {
  const names = () => presetList(store.tree!).map((p) => p.name).filter(Boolean);
  const now = () => currentPreset(store.tree!);
  beforeEach(async () => {
    localStorage.clear();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(fx))));
    await store.connect("sim");
    store.setlists = { lists: [], active: null };
    store.notice = "";
  });
  afterEach(async () => { await store.disconnect(); vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear(); });

  /** Two lists of three songs each, the first active; returns the preset names used. */
  function lists() {
    const [a, b, c, d] = names();
    const one = store.createSetlist("One");
    for (const p of [a, b, c]) store.addToSetlist(one, p);
    const two = store.createSetlist("Two");
    for (const p of [d, c, b]) store.addToSetlist(two, p);
    return { a, b, c, d, one, two };
  }

  it("says there is no active setlist instead of doing nothing", async () => {
    const before = now();
    await store.runSetlistAction("setlist:next");
    expect(store.notice).toBe("There is no active setlist: choose one in Library › Setlists.");
    expect(now()).toBe(before);
    await store.runSetlistAction("setlist:nextList");
    expect(store.notice).toBe("There are no setlists yet.");
  });

  it("goes to the first, last, next, previous and a numbered song", async () => {
    const { a, b, c } = lists();
    await store.runSetlistAction("setlist:last");
    expect(now()).toBe(c);
    await store.runSetlistAction("setlist:first");
    expect(now()).toBe(a);
    await store.runSetlistAction("setlist:next");
    expect(now()).toBe(b);
    await store.runSetlistAction("setlist:prev");
    expect(now()).toBe(a);
    await store.runSetlistAction("setlist:song=3");
    expect(now()).toBe(c);
    await store.runSetlistAction("setlist:song=9");
    expect(store.notice).toBe("One has no song 9.");
    expect(now()).toBe(c);
  });

  it("picks a song by program number, program 0 being the first song", async () => {
    const { a, b } = lists();
    await store.runSetlistAction("setlist:programSong", 1);
    expect(now()).toBe(b);
    await store.runSetlistAction("setlist:programSong", 0);
    expect(now()).toBe(a);
    await store.runSetlistAction("setlist:programSong", 3);
    expect(store.notice).toBe("One has no song 4.");
  });

  it("says when a song's preset is not on the pedal", async () => {
    const { one } = lists();
    store.addToSetlist(one, "No such preset");
    await store.runSetlistAction("setlist:song=4");
    expect(store.notice).toBe("Song 4 of One uses No such preset, which this pedal does not have.");
  });

  it("chooses setlists by number or in order, starting each at its first song", async () => {
    const { a, d, one, two } = lists();
    await store.runSetlistAction("setlist:list=2");
    expect(store.setlists.active).toBe(two);
    expect(store.notice).toBe("Setlist: Two");
    expect(now()).toBe(d);
    await store.runSetlistAction("setlist:nextList");
    expect(store.notice).toBe("That is the last setlist.");
    await store.runSetlistAction("setlist:prevList");
    expect(store.setlists.active).toBe(one);
    expect(now()).toBe(a);
    await store.runSetlistAction("setlist:prevList");
    expect(store.notice).toBe("That is the first setlist.");
    await store.runSetlistAction("setlist:list=7");
    expect(store.notice).toBe("There is no setlist 7.");
    expect(store.setlists.active).toBe(one);
  });

  it("ignores a target that is not an action", async () => {
    lists();
    const before = now();
    await store.runSetlistAction("root\\app\\reverb\\mix");
    expect(now()).toBe(before);
    expect(store.notice).toBe("");
  });

  it("runs actions the bridge reports one after another, in order", async () => {
    const { b, c } = lists();
    let on: Parameters<typeof api.bridgeStart>[2] | undefined;
    vi.spyOn(api, "bridgeStart").mockImplementation(async (_x, _r, handlers) => { on = handlers; return () => {}; });
    vi.spyOn(api, "bridgeStop").mockResolvedValue(undefined);
    await store.startBridge();
    expect(store.bridgeOn).toBe(true);
    const order: string[] = [];
    const run = vi.spyOn(store, "runSetlistAction").mockImplementation(async (t) => { order.push(`start ${t}`); await new Promise((r) => setTimeout(r, 5)); order.push(`end ${t}`); });
    on!.action!({ action: "setlist:song=2", value: 127 });
    on!.action!({ action: "setlist:next", value: 127 });
    await vi.waitFor(() => expect(order).toHaveLength(4));
    expect(order).toEqual(["start setlist:song=2", "end setlist:song=2", "start setlist:next", "end setlist:next"]);
    run.mockRestore();
    on!.action!({ action: "setlist:song=2", value: 127 });
    on!.action!({ action: "setlist:next", value: 127 });
    await vi.waitFor(() => expect(now()).toBe(c));
    expect(b).not.toBe(c);
    await store.stopBridge();
  });
});
