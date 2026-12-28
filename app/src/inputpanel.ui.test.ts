// The IN tile in the grid opens the input gains with each input's level.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import fx from "../public/tree.json";
import ampRaw from "../../tests/fixtures/amp_station_tree.txt?raw";
import App from "./App.svelte";
import InputPanel from "./components/InputPanel.svelte";
import { store } from "./lib/store.svelte";
import { INPUT, afterGain, inputChannels } from "./lib/inputs";
import { MeterState, meters } from "./lib/meters.svelte";
import { Tree, type RawNode } from "./lib/model";

const GAIN = `${INPUT}\\gain1`;
beforeEach(() => { vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(fx)))); Element.prototype.scrollIntoView = vi.fn(); });
afterEach(async () => { cleanup(); await store.disconnect(); vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); });

async function open() {
  render(App);
  await fireEvent.click(screen.getByTestId("connect-demo"));
  await fireEvent.click(await screen.findByTestId("pill-in"));
  return screen.findByTestId("input-panel");
}

describe("input panel", () => {
  it("opens from the IN tile with a gain and a live level per input, and Escape closes it", async () => {
    const panel = await open();
    expect(screen.getByTestId("pill-in").getAttribute("aria-pressed")).toBe("true");
    expect(within(panel).getAllByTestId("param").map((p) => p.dataset.path)).toEqual([GAIN, `${INPUT}\\gain2`]);
    await waitFor(() => expect(screen.getByTestId("input-meter-1").getAttribute("aria-valuenow")).not.toBeNull());
    expect(screen.getByTestId("input-meter-2").dataset.zone).toBe("none");
    expect(screen.queryByTestId("input-blocked")).toBeNull();
    await fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("input-panel")).toBeNull());
    expect(document.activeElement).toBe(screen.getByTestId("pill-in"));
  });
  it("changes the gain in the demo without marking the preset edited", async () => {
    const panel = await open();
    store.setEditing(true);
    const before = Number(store.tree!.get(GAIN)!.value);
    await fireEvent.keyDown(within(panel).getAllByTestId("dial")[0], { key: "ArrowUp" });
    await waitFor(() => expect(Number(store.tree!.get(GAIN)!.value)).toBeGreaterThan(before));
    expect(store.dirty).toBe(false);
  });
  it("changes the gain on a pedal too, with no simulator-only note", async () => {
    await open();
    store.setEditing(true);
    store.source = "usb";
    store.setValue(GAIN, 6);
    await waitFor(() => expect(store.tree!.get(GAIN)!.value).toBe(6));
    expect(store.notice).toBeFalsy();
    expect(screen.queryByTestId("input-blocked")).toBeNull();
    store.source = "sim";
  });
  it("shows the level after gain, so the bar and its colour follow the dial", async () => {
    await open();
    meters.stop(); meters.stop(); // no more demo readings: only the ones below
    meters.ingest({ inputs: [-10, -110], outputs: [null, null] }, 0);
    const m = screen.getByTestId("input-meter-1");
    await waitFor(() => expect(m.getAttribute("aria-valuenow")).toBe("-10"));
    expect(m.dataset.zone).toBe("hot");
    store.setEditing(true);
    store.setValue(GAIN, 12);
    await waitFor(() => expect(screen.getByTestId("input-peak-1").textContent).toBe("2 dB"));
    expect(m.dataset.zone).toBe("clip");
    expect(screen.getByTestId("input-peak-2").textContent).toBe("silent");
    expect([afterGain(-20, -5), afterGain(-110, 15), afterGain(null, 3)]).toEqual([-25, -110, null]);
  });
  it("finds the AMP Station's gain and pad in their own folders", () => {
    const nodes: RawNode[] = ampRaw.split(/\r?\n/).filter(Boolean).map((l) => { const i = l.indexOf(":{"); return { path: l.slice(0, i), meta: JSON.parse(l.slice(i + 1)) }; });
    expect(inputChannels(new Tree(nodes)).map((c) => [c.gain?.path, c.pad?.path, c.connected])).toEqual([
      [`${INPUT}\\in1\\gain1`, `${INPUT}\\in1\\pad1`, null], [`${INPUT}\\in2\\gain2`, `${INPUT}\\in2\\pad2`, null],
    ]);
  });
  it("shows a pad beside each gain on an AMP Station, and says whether each jack is in use", async () => {
    const nodes: RawNode[] = ampRaw.split(/\r?\n/).filter(Boolean).map((l) => { const i = l.indexOf(":{"); return { path: l.slice(0, i), meta: JSON.parse(l.slice(i + 1)) }; });
    const pads = inputChannels(new Tree(nodes)).map((c) => c.pad!.path);
    const jack = (n: number, value: string): RawNode => ({ path: `${INPUT}\\_connected${n}`, meta: { desc: "Connected", value, type: "enum", def: "NO", options: ["NO", "YES"] } });
    await store.connect("sim");
    store.tree = new Tree([...nodes, jack(1, "YES"), jack(2, "NO")]);
    render(InputPanel);
    const one = screen.getByTestId("input-1"), two = screen.getByTestId("input-2");
    expect(within(one).getAllByTestId("param").map((p) => p.dataset.path)).toContain(pads[0]);
    expect(within(two).getAllByTestId("param").map((p) => p.dataset.path)).toContain(pads[1]);
    expect(one.querySelector(".jack i")!.classList.contains("on")).toBe(true);
    expect(two.querySelector(".jack i")!.classList.contains("on")).toBe(false);
    expect(one.querySelector(".jack")!.textContent).not.toBe(two.querySelector(".jack")!.textContent);
  });
  it("the meters keep running until the last view showing them closes", () => {
    const m = new MeterState();
    m.start(); m.start();
    m.ingest({ inputs: [-10, null], outputs: [null, null] }, 0);
    m.stop();
    expect(m.levels.inputs[0]).toBe(-10);
    m.stop();
    expect(m.levels.inputs[0]).toBeNull();
  });
});
