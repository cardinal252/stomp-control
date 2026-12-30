// Faceplate control style: which blocks get a drawn amp or pedal, and that the drawn controls work.
import { tick } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import fx from "../public/tree.json";
import App from "./App.svelte";
import { Tree } from "./lib/model";
import { ampFamily, faceFor, facePaths } from "./lib/faceplates";
import { loadControlStyle } from "./lib/prefs";
import { store } from "./lib/store.svelte";
import Faceplate from "./components/Faceplate.svelte";

const A = "root\\app\\";
const tree = () => new Tree(fx.nodes as any);
// VxAmp came with firmware 2.5.3; the demo tree is older. Shapes from tests/fixtures/pro_253_tree.txt.
const VX = `${A}vxamp`;
const vxNodes = (model: string) => [
  { path: VX, meta: { type: "item", item_type: "block", desc: "VxAmp", value: "" } },
  { path: `${VX}\\on_off`, meta: { type: "enum", desc: "Enable", options: ["ON", "OFF"], value: "ON" } },
  { path: `${VX}\\model`, meta: { type: "plist", desc: "Model", ref: "root\\vxamp_list", value: model } },
  { path: `${VX}\\gain`, meta: { type: "float", desc: "Gain", min: -20, max: 20, shape: 0.5, dec: 1, unit: "dB", value: 0 } },
  ...[["lvl", "Volume"], ["bass", "Bass"], ["mid", "Mid"], ["treble", "Treble"], ["sag", "Sag"]].map(([k, desc]) => ({ path: `${VX}\\${k}`, meta: { type: "float", desc, min: 0, max: 100, shape: 0.5, dec: 0, unit: "%", value: 50 } })),
];
const withVx = (model = "CR - My Match") => new Tree([...(fx.nodes as any[]), ...vxNodes(model)] as any);

describe("faceFor", () => {
  it("picks an amp family from the model name; an unknown name gets the generic one, no name gets none", () => {
    expect(ampFamily("CR - British Clean")).toBe("british");
    expect(ampFamily("CR - British 900")).toBe("british");
    expect(ampFamily("CR - American Clean")).toBe("american");
    expect(ampFamily("CR - Cali")).toBe("cali");
    expect(ampFamily("CR - MT Zone")).toBe("cali");
    expect(ampFamily("My own capture")).toBe("cali");
    expect(ampFamily(undefined)).toBeNull();
  });
  it("the Rotary's legends are short enough for a two-column pedal (its first knob is really Drum-Horn Speed Ratio)", () => {
    const f = faceFor(tree(), `${A}rotary`, "Rotary")!;
    expect(f.knobs.map((k) => k.legend)).toEqual(["RATIO", "STEREO", "DRY-WET", "LEVEL"]);
  });
  it("the amp has its five controls: gain, bass, middle, treble, volume", () => {
    const f = faceFor(tree(), `${A}amp`, "Amp")!;
    expect(f.kind).toBe("amp");
    expect(f.family).toBe("british");
    expect(f.knobs.map((k) => k.legend)).toEqual(["GAIN", "BASS", "MIDDLE", "TREBLE", "VOLUME"]);
    expect(f.knobs.map((k) => k.path.split("\\").pop())).toEqual(["gain", "low", "mid", "treble", "lvl"]);
  });
  it("an amp model it does not know by name still gets a faceplate", () => {
    const t = tree();
    t.apply([{ path: `${A}amp\\model`, value: "Some capture" }]);
    expect(faceFor(t, `${A}amp`, "Amp")?.kind).toBe("amp");
  });
  it("reverb gets the studio layout: a top row of Level, Decay, Pre-Delay, Mix, a bottom row of Tone, Hi Cut, Spread, Mod, the mode as its type", () => {
    const t = tree();
    for (const k of ["reverb", "reverb2"]) {
      const f = faceFor(t, `${A}${k}`, "Reverb")!;
      expect(f).toMatchObject({ kind: "verb", cat: "reverb", small: 4, mode: `${A}${k}\\mode` });
      expect(f.knobs.map((x) => x.legend)).toEqual(["LEVEL", "DECAY", "PRE-DELAY", "MIX", "TONE", "HI CUT", "SPREAD", "MOD"]);
      expect(facePaths(f).has(`${A}${k}\\mode`)).toBe(true);
    }
  });
  it("chorus gets the compact layout (Vintage Chorus one row, a Mod Engine in Chorus mode adds the cuts); Flanger mode and Vintage Flanger get the flanger", () => {
    const t = tree();
    const vin = faceFor(t, `${A}chorus`, "Vintage Chorus")!;
    expect(vin).toMatchObject({ kind: "chorus", small: 0 });
    expect(vin.knobs.map((k) => k.legend)).toEqual(["LEVEL", "RATE", "DEPTH"]);
    t.apply([{ path: `${A}mod\\mode`, value: "Chorus" }]);
    const mod = faceFor(t, `${A}mod`, "Chorus")!;
    expect(mod).toMatchObject({ kind: "chorus", small: 2 });
    expect(mod.knobs.map((k) => k.legend)).toEqual(["LOW", "HIGH", "LEVEL", "RATE", "DEPTH"]);
    expect(mod.knobs[0].ends).toEqual(["FLAT", "CUT"]);
    t.apply([{ path: `${A}mod\\mode`, value: "Flanger" }]);
    const fl = faceFor(t, `${A}mod`, "Flanger")!;
    expect(fl.kind).toBe("flanger");
    expect(fl.knobs.map((k) => k.legend)).toEqual(["RATE", "DEPTH", "MIX"]);
    // Vintage Flanger (not in this older tree): Rate, Manual, Depth; Resonance stays a dial.
    const vf = new Tree([...(fx.nodes as any[]),
      ...["manual", "depth", "rate", "res"].map((k) => ({ path: `${A}flanger\\${k}`, meta: { desc: k, type: "float", min: 0, max: 100, value: 50 } }))]);
    const v = faceFor(vf, `${A}flanger`, "Vintage Flanger")!;
    expect(v.kind).toBe("flanger");
    expect(v.knobs.map((k) => k.legend)).toEqual(["RATE", "MANUAL", "DEPTH"]);
    expect(facePaths(v).has(`${A}flanger\\res`)).toBe(false);
  });
  it("a Mod Engine in Phaser mode is a one-knob phaser: Speed only, the rest stays as dials", () => {
    const t = tree();
    for (const k of ["mod", "mod_pre"]) {
      t.apply([{ path: `${A}${k}\\mode`, value: "Phaser" }]);
      const f = faceFor(t, `${A}${k}`, "Phaser")!;
      expect(f.kind).toBe("phaser");
      expect(f.knobs.map((x) => [x.legend, x.path.split("\\").slice(-2).join("/")])).toEqual([["SPEED", "rate/rawdata"]]);
      expect(facePaths(f).has(`${A}${k}\\dpth`)).toBe(false);
    }
  });
  it("effects are pedals in their chain colour, with only their own controls on the box", () => {
    const t = tree();
    const gate = faceFor(t, `${A}dtchr`, "Detune Chorus")!;
    expect(gate).toMatchObject({ kind: "pedal", cat: "mod", title: "Detune Chorus" });
    expect(gate.knobs.length).toBeGreaterThan(1);
    // The noise gate: Threshold and Decay (Release) with MIN / MAX, the Source as its mode switch.
    const ng = faceFor(t, `${A}gate`, "Noise Gate")!;
    expect(ng).toMatchObject({ kind: "gate", cat: "gate", mode: `${A}gate\\source` });
    expect(ng.knobs.map((k) => [k.legend, k.path.split("\\").pop(), k.ends?.join("/")])).toEqual([["THRESHOLD", "threshold", "MIN/MAX"], ["DECAY", "release", "MIN/MAX"]]);
    expect(facePaths(ng).has(`${A}gate\\attack`)).toBe(false);
    // The Compressor: Studio mode is the six-knob studio face, Dyn mode the two-knob one; Dynamic Comp is two-knob too.
    t.apply([{ path: `${A}comp\\md`, value: "Studio" }]);
    const stu = faceFor(t, `${A}comp`, "Compressor")!;
    expect(stu).toMatchObject({ kind: "studio", cat: "comp", small: 3 });
    expect(stu.knobs.map((k) => k.legend)).toEqual(["KNEE", "OUT", "THRESH", "RATIO", "ATTACK", "RELEASE"]);
    t.apply([{ path: `${A}comp\\md`, value: "Dyn" }]);
    const dyn = faceFor(t, `${A}comp`, "Compressor")!;
    expect(dyn.kind).toBe("dyna");
    expect(dyn.knobs.map((k) => [k.legend, k.path.split("\\").pop()])).toEqual([["OUTPUT", "makeup"], ["SENSITIVITY", "sensitivity"]]);
    const dc = faceFor(t, `${A}dyna_comp`, "Dynamic Comp")!;
    expect(dc.kind).toBe("dyna");
    expect(dc.knobs.map((k) => k.path.split("\\").pop())).toEqual(["output", "sensitivity"]);
    expect(facePaths(dc).has(`${A}dyna_comp\\clean`)).toBe(false);
    for (const k of ["delay", "delay2"]) {
      const d = faceFor(t, `${A}${k}`, "Delay")!;
      expect(d).toMatchObject({ kind: "delay", small: 4, display: `${A}${k}\\dlytime\\rawdata`, mode: `${A}${k}\\dlytime\\sbdv` });
      expect(d.knobs.map((x) => x.legend)).toEqual(["LEVEL", "TIME", "REPEATS", "MIX", "FILTER", "TAPE", "SPEED", "DEPTH"]);
      expect(d.knobs[4].path).toBe(`${A}${k}\\tcfolder\\hi_damp`);
      expect(facePaths(d).has(`${A}${k}\\dlytime\\sbdv`)).toBe(true);
    }
    const od = faceFor(t, `${A}drive`, "Overdrive")!;
    expect(od).toMatchObject({ kind: "drive", small: 3 });
    expect(od.knobs.map((k) => k.legend)).toEqual(["BASS", "MIDS", "TREBLE", "LEVEL", "GAIN"]);
    // Firmware with only gain, treble and level gets just those, in the same places.
    const old = new Tree((fx.nodes as any[]).filter((n) => !/^root\\app\\drive\\(low|mid)$/.test(n.path)));
    expect(faceFor(old, `${A}drive`, "Overdrive")!.knobs.map((k) => k.legend)).toEqual(["TREBLE", "LEVEL", "GAIN"]);
    expect(facePaths(gate).has(gate.knobs[0].path)).toBe(true);
  });
  it("the wah is a treadle plus its three knobs; Virtual Capo is the pitch shifter; Dual Detune has a row of knobs per voice", () => {
    const t = tree();
    const wah = faceFor(t, `${A}exp\\wfolder`, "Wah")!;
    expect(wah.kind).toBe("wah");
    expect(wah.cat).toBe("expr");
    expect(wah.treadle).toBe(`${A}exp\\wfolder\\pos`);
    const capo = faceFor(t, `${A}pitch`, "Virtual Capo")!;
    expect(capo).toMatchObject({ kind: "pitch", mode: `${A}pitch\\mode` }); // no Engine in this older tree: the Mode is the toggle
    expect(capo.knobs.map((k) => k.legend)).toEqual(["BLEND", "SHIFT"]);
    expect(capo.knobs[1].marks?.map((m) => m.value)).toEqual([-24, -12, -7, 0, 7, 12, 24]);
    t.apply([{ path: `${A}pitch\\v2folder\\on_off`, value: "ON" }]);
    const dual = faceFor(t, `${A}pitch`, "Dual Detune")!;
    expect(dual).toMatchObject({ kind: "detune", cat: "pitch", small: 3 });
    expect(dual.knobs.map((k) => k.path.replace(`${A}pitch\\`, ""))).toEqual(["detune", "pan", "lvl1", "v2folder\\detune", "v2folder\\pan", "v2folder\\lvl"]);
  });
  it("Classic Pitch has a treadle; Heel and Toe replace Transpose in Flex mode, and what is not drawn stays below", () => {
    const t = tree();
    const P = `${A}pitch_time`;
    const tr = faceFor(t, P, "Classic Pitch")!;
    expect(tr).toMatchObject({ kind: "bend", cat: "pitch", flex: false, mode: `${P}\\alg`, treadle: `${P}\\fctrl` });
    expect(tr.knobs.map((k) => k.legend)).toEqual(["TRANSPOSE", "DETUNE", "DRY", "WET"]);
    for (const k of ["mode", "fheel", "ftoe", "pan"]) expect(facePaths(tr).has(`${P}\\${k}`)).toBe(false);
    t.apply([{ path: `${P}\\mode`, value: "Flex" }]);
    const fl = faceFor(t, P, "Classic Pitch")!;
    expect(fl.flex).toBe(true);
    expect(fl.knobs.map((k) => k.legend)).toEqual(["HEEL", "TOE", "DETUNE", "DRY", "WET"]);
    expect(facePaths(fl).has(`${P}\\tPitch`)).toBe(false);
  });
  it("Pickup Sim draws its input, output, mix and pan; the output's menu stays below as well", () => {
    const f = faceFor(tree(), `${A}pickup`, "Pickup Sim")!;
    expect(f).toMatchObject({ kind: "pickup", cat: "misc", mode: `${A}pickup\\in_pick`, output: `${A}pickup\\out_pick` });
    expect(f.knobs.map((k) => k.legend)).toEqual(["DRY-WET", "PAN"]);
    expect(facePaths(f).has(`${A}pickup\\in_pick`)).toBe(true);
    expect(facePaths(f).has(`${A}pickup\\out_pick`)).toBe(false);
  });
  it("a VxAmp is a tone-match head: its six controls and the loaded match; the match's menu stays below", () => {
    const f = faceFor(withVx(), VX, "VxAmp")!;
    expect(f).toMatchObject({ kind: "match", cat: "amp", tag: "TONE MATCH", model: `${VX}\\model` });
    expect(f.knobs.map((k) => [k.legend, k.path.split("\\").pop()])).toEqual([["GAIN", "gain"], ["BASS", "bass"], ["MIDDLE", "mid"], ["TREBLE", "treble"], ["SAG", "sag"], ["VOLUME", "lvl"]]);
    expect(f.knobs[0].marks).toEqual([{ value: 0, text: "0" }]);
    expect(facePaths(f)).toEqual(new Set(f.knobs.map((k) => k.path)));
    expect(faceFor(withVx(""), VX, "VxAmp")?.kind).toBe("match"); // nothing loaded: the knobs still work
    expect(faceFor(tree(), VX, "VxAmp")).toBeNull(); // firmware without the block
  });
  it("blocks with no drawing (cab, parametric EQ) return null; the EQ is its bands and level", () => {
    const t = tree();
    for (const k of ["ir", "parametric_eq", "crossover"]) expect(faceFor(t, `${A}${k}`, k)).toBeNull();
    const eq = faceFor(t, `${A}eq`, "EQ");
    expect(eq?.kind).toBe("geq");
    expect(eq?.knobs.length).toBeGreaterThan(1);
    expect(eq?.level).toMatch(/eq_nbands\\level$/);
    expect(facePaths(eq!).has(eq!.level!)).toBe(true);
  });
});

describe("Dual Amp", () => {
  it("the amp's face carries the second amp, its pans and its own paths", () => {
    const f = faceFor(tree(), `${A}amp`, "Amp")!;
    expect(f.second?.tag).toBe("AMP 2");
    expect(f.second?.knobs.map((k) => k.path.split("\\").slice(-2).join("\\"))).toEqual(["nam2\\gain", "nam2\\low", "nam2\\mid", "nam2\\treble", "nam2\\lvl"]);
    expect(f.dual?.pans.map((p) => p.split("\\").pop())).toEqual(["pan1", "pan2"]);
    const hidden = facePaths(f);
    for (const r of ["on_off", "model", "pan1", "pan2", "gain"]) expect(hidden.has(`${A}amp\\nam2\\${r}`)).toBe(true);
  });
  it("a pedal without a Dual Amp has no second plate", () => {
    const t = new Tree((fx.nodes as any[]).filter((n) => !n.path.startsWith(`${A}amp\\nam2`)));
    const f = faceFor(t, `${A}amp`, "Amp")!;
    expect(f.second).toBeUndefined();
    expect(f.dual).toBeUndefined();
  });
});

describe("the Faceplates control style", () => {
  beforeEach(() => { vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(fx)))); });
  afterEach(async () => { cleanup(); await store.disconnect(); vi.unstubAllGlobals(); localStorage.clear(); store.controlStyle = "sliders"; });

  it("is remembered, and an unknown stored value falls back to dials", () => {
    localStorage.setItem("stomp.controlStyle", "faceplates");
    expect(loadControlStyle()).toBe("faceplates");
    localStorage.setItem("stomp.controlStyle", "nonsense");
    expect(loadControlStyle()).toBe("dials");
  });

  async function open(path: string) {
    store.controlStyle = "faceplates";
    render(App);
    await fireEvent.click(screen.getByTestId("connect-demo"));
    await screen.findByTestId("chain");
    store.select(path);
    await tick();
  }

  it("is chosen in Settings > Theme", async () => {
    render(App);
    await fireEvent.click(screen.getByTestId("connect-demo"));
    await screen.findByTestId("chain");
    await fireEvent.click(screen.getByTestId("open-settings"));
    await screen.findByTestId("settings");
    await fireEvent.click(screen.getByRole("button", { name: "Theme" }));
    const group = screen.getByRole("group", { name: "Default control style" });
    await fireEvent.click(Array.from(group.querySelectorAll("button")).find((b) => b.textContent === "Faceplates")!);
    expect(localStorage.getItem("stomp.controlStyle")).toBe("faceplates");
    expect(store.controlStyle).toBe("faceplates");
  });

  it("draws the amp, with the knobs working from the keyboard", async () => {
    await open(`${A}amp`);
    const plate = await screen.findByTestId("faceplate");
    expect(plate.getAttribute("data-face")).toBe("british");
    const knobs = screen.getAllByTestId("face-knob");
    expect(knobs).toHaveLength(5);
    const gain = knobs.find((k) => k.getAttribute("aria-label") === "Gain")!;
    await fireEvent.keyDown(gain, { key: "End" });
    await waitFor(() => expect(gain.getAttribute("aria-valuenow")).toBe("1"));
  });

  it("the knobs on the faceplate are not listed again below it, but the other controls still are", async () => {
    await open(`${A}amp`);
    await screen.findByTestId("faceplate");
    const paths = screen.getAllByTestId("param").map((p) => p.getAttribute("data-path"));
    expect(paths).not.toContain(`${A}amp\\gain`);
    expect(paths).toContain(`${A}amp\\model`);
  });

  it("the Dual Amp is one switch while off, and opens its own plate and pans when switched on", async () => {
    await open(`${A}amp`);
    await screen.findByTestId("faceplate");
    const section = screen.getByTestId("dual-amp");
    expect(screen.queryByTestId("faceplate-2")).toBeNull();
    const sw = section.querySelector('[role="switch"]') as HTMLButtonElement;
    if (sw.getAttribute("aria-checked") !== "true") await fireEvent.click(sw);
    const second = await screen.findByTestId("faceplate-2");
    expect(second.querySelectorAll('[data-testid="face-knob"]')).toHaveLength(5);
    expect(screen.getByTestId("dual-pans")).toBeTruthy();
    expect(screen.getAllByTestId("faceplate")).toHaveLength(1);
    const paths = screen.getAllByTestId("param").map((p) => p.getAttribute("data-path"));
    expect(paths).not.toContain(`${A}amp\\nam2\\gain`);
  });

  it("a pedal's footswitch turns the block on and off", async () => {
    await open(`${A}comp`);
    const foot = await screen.findByTestId("footswitch");
    const before = foot.getAttribute("aria-pressed");
    await fireEvent.click(foot);
    await waitFor(() => expect(foot.getAttribute("aria-pressed")).not.toBe(before));
  });

  it("the wah treadle is a slider on the wah's position", async () => {
    await open(`${A}exp`);
    await store.setValue(`${A}exp\\wfolder\\on_off`, "ON");
    const treadle = await screen.findByTestId("face-treadle");
    expect(treadle.getAttribute("role")).toBe("slider");
    await fireEvent.keyDown(treadle, { key: "Home" });
    await waitFor(() => expect(treadle.getAttribute("aria-valuenow")).toBe("0"));
  });

  it("the EQ is drawn as a graphic EQ: a fader per band that sets the node", async () => {
    await open(`${A}eq`);
    const faders = await screen.findAllByTestId("face-fader");
    expect(faders.length).toBeGreaterThan(1);
    await fireEvent.keyDown(faders[0], { key: "End" });
    await waitFor(() => expect(faders[0].getAttribute("aria-valuenow")).toBe("1"));
    faders[0].getBoundingClientRect = () => ({ top: 0, height: 100, bottom: 100, left: 0, right: 38, width: 38, x: 0, y: 0, toJSON() {} });
    await fireEvent.pointerDown(faders[0], { clientY: 75, pointerId: 1 });
    await fireEvent.pointerMove(faders[0], { clientY: 25, pointerId: 1 });
    await fireEvent.pointerUp(faders[0], { pointerId: 1 });
    await waitFor(() => expect(Number(faders[0].getAttribute("aria-valuenow"))).toBeCloseTo(0.75, 1));
    await fireEvent.keyDown(faders[0], { key: "ArrowDown" });
    await fireEvent.keyDown(faders[0], { key: "Home" });
    await waitFor(() => expect(faders[0].getAttribute("aria-valuenow")).toBe("0"));
  });

  it.each([["CR - My Match", "My Match"], ["", "NO MATCH LOADED"]])("the VxAmp's screen names the loaded match (%s), and its knobs work", async (model, shown) => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ...fx, nodes: [...(fx.nodes as any[]), ...vxNodes(model)] }))));
    await store.connect("sim");
    store.editing = true;
    render(Faceplate, { face: faceFor(store.tree!, VX, "VxAmp")!, power: VX, on: true });
    expect(screen.getByTestId("faceplate").getAttribute("data-face")).toBe("match");
    expect(screen.getByTestId("face-match").textContent?.trim()).toBe(shown);
    expect(screen.getAllByTestId("face-knob")).toHaveLength(6);
    const sag = screen.getByRole("slider", { name: "Sag" });
    await fireEvent.keyDown(sag, { key: "End" });
    await waitFor(() => expect(sag.getAttribute("aria-valuenow")).toBe("1"));
  });

  it("blocks without a drawing show the dials as usual", async () => {
    await open(`${A}ir`);
    await screen.findByTestId("block-title");
    expect(screen.queryByTestId("faceplate")).toBeNull();
  });
});
