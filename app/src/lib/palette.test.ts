// The command palette's actions: each one calls the store method its button calls, and says why it cannot run.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fx from "../../public/tree.json";
import { librarySheet } from "./librarysheet.svelte";
import { models } from "./models.svelte";
import { paletteItems } from "./palette";
import { store } from "./store.svelte";

const item = (id: string) => paletteItems().find((i) => i.id === id)!;

beforeEach(async () => {
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(fx))));
  await store.connect("sim");
});
afterEach(async () => {
  vi.restoreAllMocks();
  await store.disconnect();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("palette actions", () => {
  it("runs the same store method as the button, for every action listed", () => {
    const calls = {
      undo: vi.spyOn(store, "undo").mockResolvedValue(undefined as never),
      redo: vi.spyOn(store, "redo").mockResolvedValue(undefined as never),
      save: vi.spyOn(store, "savePreset").mockResolvedValue(undefined as never),
      compare: vi.spyOn(store, "toggleCompare").mockResolvedValue(undefined as never),
      tap: vi.spyOn(store, "tapTempo").mockReturnValue(undefined as never),
      tuner: vi.spyOn(store, "openTuner").mockReturnValue(undefined as never),
      live: vi.spyOn(store, "enterLive").mockReturnValue(undefined as never),
      settings: vi.spyOn(store, "openSettings").mockReturnValue(undefined as never),
      models: vi.spyOn(models, "show").mockResolvedValue(undefined as never),
      library: vi.spyOn(librarySheet, "show").mockReturnValue(undefined as never),
    };
    expect(paletteItems().filter((i) => i.group === "actions").map((i) => i.id)).toEqual(Object.keys(calls));
    for (const [id, spy] of Object.entries(calls)) {
      item(id).run();
      expect(spy, id).toHaveBeenCalledTimes(1);
      for (const [other, s] of Object.entries(calls)) if (other !== id) expect(s, `${id} also ran ${other}`).not.toHaveBeenCalled();
      spy.mockClear();
    }
  });

  it("says why an edit cannot run: editing locked, or nothing to do", () => {
    store.setEditing(false);
    const locked = item("undo").disabled;
    expect(locked).toBeTruthy();
    expect(item("tap").disabled).toBe(locked);
    expect(item("tuner").disabled).toBeUndefined();
    store.setEditing(true);
    expect(item("undo").disabled).toBeTruthy();
    expect(item("undo").disabled).not.toBe(locked);
    expect(item("tap").disabled).toBeUndefined();
  });

  it("lists nothing with no pedal connected", async () => {
    await store.disconnect();
    expect(paletteItems()).toEqual([]);
  });
});
