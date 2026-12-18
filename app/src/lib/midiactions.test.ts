// Setlist actions on MIDI bridge rules: the target format, running each action through the store, the bridge
// running fired actions one after another, and rule files keeping only actions this app knows.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fx from "../../public/tree.json";
import * as api from "./api";
import { store } from "./store.svelte";
import { currentPreset, presetList } from "./model";
import { actionTarget, isActionTarget, parseAction, SETLIST_ACTIONS } from "./midiactions";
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
