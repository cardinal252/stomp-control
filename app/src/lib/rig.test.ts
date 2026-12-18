// Rig setlists: a song can choose presets on the other pedals too, and each pedal keeps its own setlists.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fx from "../../public/tree.json";
import * as api from "./api";
import * as mod from "./store.svelte";
import { pedalKey, pedals } from "./store.svelte";
import { loadSetlistsFor, readRig, saveSetlists, setlistStepIndex, setlistsKey, type Setlist } from "./library";
import { parseSetlists, serializeSetlists } from "./transfer";
import { presetList } from "./model";

describe("rig data", () => {
  beforeEach(() => localStorage.clear());
  it("keeps each unit's setlists apart and starts a new unit from its model's old list", () => {
    expect(setlistsKey("k1", "PRO")).toBe("unit.k1");
    expect(setlistsKey(null, "PRO")).toBe("PRO");
    const old = { lists: [{ id: "x", name: "Gig", items: [{ preset: "A", note: "", song: "" }] }], active: "x" };
    saveSetlists("PRO", old);
    expect(loadSetlistsFor("k1", "PRO")).toEqual(old); // first time: the model's list
    saveSetlists(setlistsKey("k1", "PRO"), { lists: [], active: null });
    expect(loadSetlistsFor("k1", "PRO").lists).toEqual([]); // from then on its own
    expect(loadSetlistsFor("k2", "PRO")).toEqual(old); // another unit of the same model is not affected
  });
  it("reads only well-formed other-pedal presets", () => {
    expect(readRig("x")).toBeUndefined();
    expect(readRig([])).toBeUndefined();
    expect(readRig([{ key: "k", name: "B", preset: "P" }, { key: "k", name: "dup", preset: "Q" }, { key: "", preset: "P" }, { key: "j", preset: "" }, { key: "j", preset: "R" }]))
      .toEqual([{ key: "k", name: "B", preset: "P" }, { key: "j", name: "", preset: "R" }]);
    expect(readRig(Array.from({ length: 20 }, (_, i) => ({ key: `k${i}`, preset: "P" })))).toHaveLength(7);
  });
  it("steps by song, so a preset used twice still finds the right song", () => {
    const l: Setlist = { id: "l", name: "L", items: ["A", "B", "A", "C"].map((preset) => ({ preset, note: "", song: "" })) };
    expect(setlistStepIndex(l, "B", 1, () => true)).toBe(2);
    expect(setlistStepIndex(l, "X", -1, (n) => n !== "C")).toBe(2);
    expect(setlistStepIndex(l, "C", 1, () => true)).toBeNull();
  });
  it("carries other-pedal presets through a setlist file", () => {
    const rig = [{ key: "k", name: "Bass rig", preset: "Clean" }];
    const back = parseSetlists(serializeSetlists([{ id: "l", name: "L", items: [{ preset: "A", note: "", song: "", rig }, { preset: "B", note: "", song: "" }] }]));
    expect(back[0].items[0].rig).toEqual(rig);
    expect(back[0].items[1].rig).toBeUndefined();
  });
});

describe("rig setlists", () => {
  const first = mod.store;
  let b: mod.AppStore;
  const current = (s: mod.AppStore) => s.tree!.get("root\\app\\preset")!.value as string;
  const names = (s: mod.AppStore) => presetList(s.tree!).map((p) => p.name);
  beforeEach(async () => {
    localStorage.clear();
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(fx))));
    await first.connect("sim");
    b = pedals.add()!;
    await b.connect("sim");
    pedals.activate("a");
  });
  afterEach(async () => {
    b.dirty = false;
    await pedals.remove("b");
    await first.disconnect();
    vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear();
  });

  it("chooses the song's preset on every pedal it names", async () => {
    // The demo has one pedal behind every slot, so record what each pedal is asked for instead of reading it back.
    const asked: [string, string][] = [];
    vi.spyOn(api, "selectPreset").mockImplementation(async (n) => { asked.push([api.currentUnit(), n]); return [{ path: "root\\app\\preset", value: n }]; });
    const [p1, p2, p3] = names(first).filter((n) => n && n !== current(first));
    const id = first.createSetlist("Gig");
    first.addToSetlist(id, p1);
    first.addToSetlist(id, p2);
    first.setSetlistRig(id, 0, b, p3);
    expect(first.setlists.lists[0].items[0].rig).toEqual([{ key: pedalKey(b), name: pedals.label(b), preset: p3 }]);
    await first.stepSetlist(1);
    expect(asked).toEqual([["a", p1], ["b", p3]]);
    expect(current(b)).toBe(p3);
    await first.stepSetlist(1); // the next song names no other pedal: b stays
    expect(asked.at(-1)).toEqual(["a", p2]);
    expect(current(b)).toBe(p3);
    first.setSetlistRig(id, 0, b, null);
    expect(first.setlists.lists[0].items[0].rig).toBeUndefined();
  });

  it("leaves a pedal with unsaved edits, or one not connected, as it is and says so", async () => {
    const asked: string[] = [];
    vi.spyOn(api, "selectPreset").mockImplementation(async (n) => { asked.push(api.currentUnit()); return [{ path: "root\\app\\preset", value: n }]; });
    const [p1, p3] = names(first).filter((n) => n && n !== current(first));
    const id = first.createSetlist("Gig");
    first.addToSetlist(id, p1);
    first.setSetlistRig(id, 0, b, p3);
    b.dirty = true;
    await first.stepSetlist(1);
    expect(asked).toEqual(["a"]);
    expect(first.notice).toMatch(/unsaved edits/);
    b.dirty = false;
    await b.disconnect();
    await first.selectPreset(names(first).find((n) => n && n !== p1)!);
    await first.stepSetlist(1);
    expect(first.notice).toMatch(/not connected/);
  });

  it("keeps two pedals of the same model's setlists apart", async () => {
    await pedals.remove("b");
    const snap = (key: string) => ({ source: "usb", name: "PRO", version: "1", key, nodes: structuredClone(fx.nodes) }) as api.Snapshot;
    vi.spyOn(api, "connect").mockResolvedValueOnce(snap("k1"));
    await first.disconnect();
    await first.connect("usb");
    first.createSetlist("Mine");
    b = pedals.add()!;
    vi.spyOn(api, "connect").mockResolvedValueOnce(snap("k2"));
    await b.connect("usb");
    b.createSetlist("Theirs");
    expect(first.setlists.lists.map((l) => l.name)).toEqual(["Mine"]);
    expect(b.setlists.lists.map((l) => l.name)).toEqual(["Theirs"]);
    await first.disconnect();
    vi.spyOn(api, "connect").mockResolvedValueOnce(snap("k1"));
    await first.connect("usb");
    expect(first.setlists.lists.map((l) => l.name)).toEqual(["Mine"]);
  });
});
