// Library > Levels against the in-memory demo device: measure, change and save, put back, and every way a run stops.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import fx from "../public/tree.json";
import LibrarySheet from "./components/LibrarySheet.svelte";
import * as api from "./lib/api";
import { librarySheet } from "./lib/librarysheet.svelte";
import { PRESET_LEVEL } from "./lib/levelmatch";
import { currentPreset, presetList } from "./lib/model";
import { hardwareBlock } from "./lib/policy";
import { store } from "./lib/store.svelte";

const lv = store.levels;
const names = () => presetList(store.tree!).map((p) => p.name).slice(0, 3);
const level = () => store.tree!.get(PRESET_LEVEL)!.value as number;
/** Each preset has its own loudness and follows its Level, with no wobble, so the results are exact. */
const LOUD = [-20, -26, -23];
const reading = () => ({ inputs: [-18, null], outputs: [LOUD[names().indexOf(currentPreset(store.tree!))] + level(), null] });
async function finish(p: Promise<unknown>) {
  let over = false;
  void p.finally(() => (over = true));
  while (!over) await vi.advanceTimersByTimeAsync(200);
  await p;
}
const measured = async () => { await finish(lv.measure(names())); expect(lv.error).toBe(""); };
const planned = () => lv.suggestions("").filter((s) => s.change).map((s) => ({ name: s.name, from: s.level, to: s.next }));

beforeEach(async () => {
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(fx))));
  await store.connect("sim");
  store.setEditing(true);
  lv.sync();
  vi.useFakeTimers();
  vi.spyOn(api, "readMeters").mockImplementation(async () => reading());
});
afterEach(async () => {
  cleanup();
  librarySheet.close();
  vi.useRealTimers();
  vi.restoreAllMocks();
  await store.disconnect();
  vi.unstubAllGlobals();
});

describe("level matching", () => {
  it("measures, saves the new levels, and puts the old ones back", async () => {
    const start = currentPreset(store.tree!);
    await measured();
    expect(lv.takes.map((x) => Math.round(x.out - x.level))).toEqual(LOUD);
    expect(currentPreset(store.tree!)).toBe(start);
    expect(store.dirty).toBe(false);

    const before = lv.takes.map((x) => x.level);
    const save = vi.spyOn(api, "savePreset");
    const plan = planned();
    await finish(lv.write(plan));
    expect(lv.error).toBe("");
    expect(save).toHaveBeenCalledTimes(plan.length);
    expect(planned()).toEqual([]);
    // measured again from what the presets now load, they really are even
    await measured();
    expect(Math.max(...lv.takes.map((x) => x.out)) - Math.min(...lv.takes.map((x) => x.out))).toBeLessThan(0.2);

    await finish(lv.putBack());
    expect(lv.written).toEqual([]);
    await measured();
    expect(lv.takes.map((x) => x.level)).toEqual(before);
  });

  it("keeps what was not put back when putting back is interrupted, so it can be finished", async () => {
    await measured();
    const plan = planned();
    expect(plan).toHaveLength(2);
    await finish(lv.write(plan));
    const real = api.savePreset;
    let calls = 0;
    const save = vi.spyOn(api, "savePreset").mockImplementation(async () => { if (++calls === 2) throw new Error("link lost"); });
    await finish(lv.putBack());
    expect(lv.error).toMatch(/link lost/);
    expect(lv.written).toEqual([plan[1]]);
    save.mockImplementation(real);
    expect(lv.progress).toBeNull();
  });

  it("is refused on a pedal, with unsaved edits, and while editing is locked", async () => {
    for (const s of ["usb", "ble", "wifi"]) expect(hardwareBlock(s, "levelMatch")).toMatch(/simulator only/);
    const select = vi.spyOn(api, "selectPreset"), write = vi.spyOn(api, "writeValue");
    store.source = "usb";
    await finish(lv.measure(names()));
    await finish(lv.write([{ name: names()[0], from: 0, to: 3 }]));
    expect(lv.error).toMatch(/simulator only/);
    store.source = "sim";
    store.dirty = true;
    await finish(lv.measure(names()));
    expect(lv.error).toMatch(/Save or discard/);
    store.dirty = false;
    store.setEditing(false);
    await finish(lv.write([{ name: names()[0], from: 0, to: 3 }]));
    expect(select).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });

  it("waits for playing, and Skip and Stop leave presets out", async () => {
    vi.mocked(api.readMeters).mockImplementation(async () => ({ inputs: [null, null], outputs: [-100, -100] }));
    const run = lv.measure(names());
    await vi.advanceTimersByTimeAsync(20_000);
    expect(lv.progress).toMatchObject({ name: names()[0], heard: 0 });
    lv.skip();
    await vi.advanceTimersByTimeAsync(2000);
    expect(lv.progress?.name).toBe(names()[1]);
    lv.stop();
    await finish(run);
    expect(lv.takes).toEqual([]);
    expect(lv.progress).toBeNull();
    expect(store.busy).toBe(false);
  });

  it("stops when the preset is changed on the pedal", async () => {
    vi.mocked(api.readMeters).mockImplementation(async () => ({ ...reading(), changes: [{ path: "root\\app\\preset", value: names()[2] }] }));
    await finish(lv.measure([names()[0]]));
    expect(lv.error).toMatch(/preset was changed/);
    expect(lv.takes).toEqual([]);
  });

  it("does not save a Level that changed since, or that the pedal did not keep, and reloads the preset", async () => {
    const save = vi.spyOn(api, "savePreset"), select = vi.spyOn(api, "selectPreset");
    const name = currentPreset(store.tree!), was = level();
    await finish(lv.write([{ name, from: was + 5, to: 1 }]));
    expect(lv.error).toMatch(/has changed since/);
    vi.spyOn(api, "writeValue").mockResolvedValue([{ path: PRESET_LEVEL, value: was + 1 }]);
    await finish(lv.write([{ name, from: was, to: was + 6 }]));
    expect(lv.error).toMatch(/did not keep/);
    // the preset on screen is loaded again, which drops the Level that was written but not saved
    expect(select).toHaveBeenLastCalledWith(name);
    expect(save).not.toHaveBeenCalled();
    expect(lv.written).toEqual([]);
  });

  it("forgets the results when another pedal connects", async () => {
    await measured();
    await store.disconnect();
    vi.useRealTimers();
    await store.connect("sim");
    lv.sync();
    expect(lv.takes).toEqual([]);
  });
});

describe("Library > Levels", () => {
  it("shows the tab in the simulator, measures the ticked presets and applies the changes", async () => {
    render(LibrarySheet);
    librarySheet.show("levels");
    await vi.advanceTimersByTimeAsync(10);
    const rows = screen.getAllByTestId("lv-row");
    await fireEvent.click(screen.getByTestId("lv-all")); // none
    expect((screen.getByTestId("lv-measure") as HTMLButtonElement).disabled).toBe(true);
    for (const r of rows.slice(0, 3)) await fireEvent.click(r.querySelector("input")!);
    expect(screen.getByTestId("lv-measure").textContent).toBe("Measure 3 presets");
    await fireEvent.click(screen.getByTestId("lv-measure"));
    expect(screen.getByTestId("lv-progress").textContent).toMatch(/Play now/);
    while (lv.progress) await vi.advanceTimersByTimeAsync(200);
    expect(screen.getAllByTestId("lv-out")).toHaveLength(3);
    await fireEvent.change(screen.getByTestId("lv-ref"), { target: { value: names()[0] } });
    await fireEvent.click(screen.getByTestId("lv-apply"));
    while (lv.progress) await vi.advanceTimersByTimeAsync(200);
    expect(lv.written.length).toBeGreaterThan(0);
    expect(screen.getByTestId("lv-back")).toBeTruthy();
  });
  it("stops the run when the sheet closes", async () => {
    render(LibrarySheet);
    librarySheet.show("levels");
    await vi.advanceTimersByTimeAsync(10);
    await fireEvent.click(screen.getByTestId("lv-measure"));
    librarySheet.close();
    await vi.advanceTimersByTimeAsync(3000);
    expect(lv.progress).toBeNull();
  });
});
