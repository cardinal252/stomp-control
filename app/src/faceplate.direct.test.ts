// Faceplate, MasterCluster and WriteError rendered directly with hand-made faces and a hand-edited tree.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import fx from "../public/tree.json";
import Faceplate from "./components/Faceplate.svelte";
import MasterCluster from "./components/MasterCluster.svelte";
import WriteError from "./components/WriteError.svelte";
import { faceFor, type Face } from "./lib/faceplates";
import { store } from "./lib/store.svelte";

const A = "root\\app\\";
beforeEach(async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(fx))));
  await store.connect("sim");
  store.editing = true;
});
afterEach(async () => { cleanup(); await store.disconnect(); vi.unstubAllGlobals(); });

const amp = (family: Face["family"]): Face => ({ kind: "amp", family, cat: "amp", title: "Amp", tag: "AMP", knobs: [{ path: `${A}amp\\gain`, legend: "GAIN" }, { path: `${A}amp\\nope`, legend: "GONE" }] });

describe("Faceplate", () => {
  it.each([
    ["british", "Britannia", "HIGH TREBLE"],
    ["cali", "SOL DORADO", "INPUT"],
    ["american", "Fairmount", "INPUT 2"],
  ] as const)("draws the %s amp with its own branding and jacks, skipping a control the pedal lacks", (fam, brand, jack) => {
    render(Faceplate, { face: amp(fam), power: `${A}amp`, on: true });
    const plate = screen.getByTestId("faceplate");
    expect(plate.getAttribute("data-face")).toBe(fam);
    expect(plate.textContent).toContain(brand);
    expect(plate.textContent).toContain(jack);
    expect(screen.getAllByTestId("face-knob")).toHaveLength(1);
    expect(plate.querySelector(".gem.lit")).toBeTruthy();
  });

  it.each([
    ["Vintage Flanger", "Vintage", "flanger"],
    ["Flanger", null, "flanger"],
  ] as const)("the flanger face %j sets a script first word only when the name has two", (title, script, big) => {
    const face: Face = { kind: "flanger", cat: "mod", title, tag: "MOD", knobs: [{ path: `${A}amp\\gain`, legend: "RATE" }] };
    render(Faceplate, { face, power: `${A}amp`, on: true });
    const plate = screen.getByTestId("faceplate");
    expect(plate.getAttribute("data-face")).toBe("flanger");
    expect(screen.getAllByTestId("face-knob")).toHaveLength(1);
    expect(plate.querySelector(".fbig")!.textContent).toBe(big);
    expect(plate.querySelector(".fscript")?.textContent ?? null).toBe(script);
    expect(plate.querySelector(".ftag")!.textContent).toBe("mod");
    expect(plate.querySelector(".lens.lit")).toBeTruthy();
  });

  it("the phaser face is one big knob, a lamp that follows power and the name in script", () => {
    const face: Face = { kind: "phaser", cat: "mod", title: "Phaser", tag: "MOD", knobs: [{ path: `${A}amp\\gain`, legend: "SPEED" }] };
    render(Faceplate, { face, power: `${A}amp`, on: false });
    const plate = screen.getByTestId("faceplate");
    expect(plate.getAttribute("data-face")).toBe("phaser");
    expect(screen.getAllByTestId("face-knob")).toHaveLength(1);
    expect(plate.querySelector(".pname")!.textContent).toBe("Phaser");
    expect(plate.querySelector(".lens.lit")).toBeNull();
    expect(screen.getByTestId("footswitch").getAttribute("aria-pressed")).toBe("false");
  });

  it("an amp with no family is drawn as the British one; power off or unknown leaves the lamp dark", () => {
    render(Faceplate, { face: amp(undefined), power: null, on: null });
    expect(screen.getByTestId("faceplate").getAttribute("data-face")).toBe("british");
    expect(document.querySelector(".gem.lit")).toBeNull();
  });

  it("the reverb face shows its type on the display; a name, a drag, a click or the arrow keys on the knob change it", async () => {
    const face = faceFor(store.tree!, `${A}reverb`, "Reverb")!;
    render(Faceplate, { face, power: `${A}reverb`, on: true });
    const mode = () => store.tree!.get(`${A}reverb\\mode`)!.value;
    const hall = screen.getByRole("radio", { name: "hall" });
    await fireEvent.click(hall);
    await waitFor(() => expect(hall.getAttribute("aria-checked")).toBe("true"));
    expect(mode()).toBe("HALL");
    expect(screen.getByTestId("face-display").getAttribute("data-text")).toBe("HALL");
    expect(screen.getAllByTestId("face-knob")).toHaveLength(8);
    const knob = screen.getByTestId("face-rotary-knob");
    // A plain click steps on one.
    await fireEvent.pointerDown(knob, { clientY: 100, pointerId: 1, button: 0 });
    await fireEvent.pointerUp(knob, { pointerId: 1 });
    await waitFor(() => expect(mode()).toBe("PLATE"));
    // Dragging up 48 px turns two steps; arrow keys one; it stops at the ends.
    await fireEvent.pointerDown(knob, { clientY: 100, pointerId: 1, button: 0 });
    await fireEvent.pointerMove(knob, { clientY: 52, pointerId: 1 });
    await fireEvent.pointerUp(knob, { pointerId: 1 });
    await waitFor(() => expect(mode()).toBe("GALAXY"));
    await fireEvent.keyDown(knob, { key: "ArrowUp" });
    await waitFor(() => expect(mode()).toBe("ETHEREAL ABYSS"));
    expect(screen.getByTestId("face-display").getAttribute("data-text")).toBe("ABYSS");
    await fireEvent.keyDown(knob, { key: "ArrowUp" });
    await waitFor(() => expect(mode()).toBe("ETHEREAL ABYSS"));
    store.editing = false;
    await waitFor(() => expect((screen.getByRole("radio", { name: "plate" }) as HTMLButtonElement).disabled).toBe(true));
    expect(knob.getAttribute("aria-disabled")).toBe("true");
  });

  it("the delay face shows its time in the window and picks the subdivision from its rotary", async () => {
    const face = faceFor(store.tree!, `${A}delay`, "Delay")!;
    render(Faceplate, { face, power: `${A}delay`, on: true });
    expect(screen.getByTestId("face-display").getAttribute("data-text")).toMatch(/^\d+\s?ms$/);
    expect(screen.getByTestId("face-display").querySelectorAll("line.on").length).toBeGreaterThan(4);
    expect(screen.getAllByTestId("face-knob")).toHaveLength(8);
    await fireEvent.click(screen.getByRole("radio", { name: "1/8" }));
    await waitFor(() => expect(store.tree!.get(`${A}delay\\dlytime\\sbdv`)!.value).toBe("1/8"));
    expect(screen.getByRole("radio", { name: "1/8" }).getAttribute("aria-checked")).toBe("true");
    store.setValue(`${A}delay\\dlytime\\rawdata`, 450);
    await waitFor(() => expect(screen.getByTestId("face-display").getAttribute("data-text")).toBe("450ms"));
  });

  it("the pitch face prints intervals round Shift and its two-way toggle switches the mode", async () => {
    const face = faceFor(store.tree!, `${A}pitch`, "Virtual Capo")!;
    render(Faceplate, { face, power: `${A}pitch`, on: true });
    const plate = screen.getByTestId("faceplate");
    expect(plate.textContent).toContain("OCT");
    expect(plate.textContent).toContain("Capo");
    await fireEvent.click(document.querySelector(".bat")!);
    await waitFor(() => expect(store.tree!.get(`${A}pitch\\mode`)!.value).toBe("Expression"));
    await fireEvent.click(screen.getByRole("radio", { name: /Transpose/ }));
    await waitFor(() => expect(store.tree!.get(`${A}pitch\\mode`)!.value).toBe("Transpose"));
  });

  it("the Dual Detune face groups its knobs by voice, and each sets its own node", async () => {
    await store.setValue(`${A}pitch\\v2folder\\on_off`, "ON");
    render(Faceplate, { face: faceFor(store.tree!, `${A}pitch`, "Dual Detune")!, power: `${A}pitch`, on: true });
    const two = screen.getByRole("group", { name: "Voice 2" });
    expect(two.querySelectorAll('[data-testid="face-knob"]')).toHaveLength(3);
    const before = store.tree!.get(`${A}pitch\\detune`)!.value;
    await fireEvent.keyDown(two.querySelector('[aria-label="Detune"]')!, { key: "End" });
    await waitFor(() => expect(store.tree!.get(`${A}pitch\\v2folder\\detune`)!.value).toBe(100));
    expect(store.tree!.get(`${A}pitch\\detune`)!.value).toBe(before);
  });

  it("the Classic Pitch face switches the algorithm and moves the treadle, which is dimmed outside Flex mode", async () => {
    const P = `${A}pitch_time`;
    const { rerender } = render(Faceplate, { face: faceFor(store.tree!, P, "Classic Pitch")!, power: P, on: true });
    expect(document.querySelector(".bright.idle")).toBeTruthy();
    await fireEvent.click(screen.getByRole("radio", { name: "Mono" }));
    await waitFor(() => expect(store.tree!.get(`${P}\\alg`)!.value).toBe("Classic Mono"));
    await store.setValue(`${P}\\mode`, "Flex");
    await rerender({ face: faceFor(store.tree!, P, "Classic Pitch")!, power: P, on: true });
    expect(document.querySelector(".bright.idle")).toBeNull();
    await fireEvent.keyDown(screen.getByTestId("face-treadle"), { key: "End" });
    await waitFor(() => expect(store.tree!.get(`${P}\\fctrl`)!.value).toBe(100));
  });

  it("the Pickup Sim face shows the output pickup on two lines, and its dial and input switch set the nodes", async () => {
    const P = `${A}pickup`;
    await store.setValue(`${P}\\out_pick`, "Humbucker Wide");
    render(Faceplate, { face: faceFor(store.tree!, P, "Pickup Sim")!, power: P, on: true });
    const line = (id: string) => screen.getByTestId(id).getAttribute("data-text")!.replace(/_+$/, "");
    expect([line("face-display"), line("face-display-2")]).toEqual(["HUMBUCKER", "WIDE"]);
    expect(document.querySelectorAll(".tick")).toHaveLength(18);
    await fireEvent.keyDown(screen.getByTestId("face-rotary-knob"), { key: "ArrowUp" });
    await waitFor(() => expect(store.tree!.get(`${P}\\out_pick`)!.value).toBe("Humbucker Wide Jazz"));
    await waitFor(() => expect(line("face-display-2")).toBe("WIDE_JAZZ"));
    await fireEvent.click(screen.getByRole("radio", { name: "Humbucker" }));
    await waitFor(() => expect(store.tree!.get(`${P}\\in_pick`)!.value).toBe("Humbucker"));
  });

  it("a pedal's footswitch toggles on/off while editing, and is disabled with editing off or no power node", async () => {
    const face = faceFor(store.tree!, `${A}comp`, "Compressor")!;
    const set = vi.spyOn(store, "setValue").mockResolvedValue(undefined as never);
    const { rerender } = render(Faceplate, { face, power: `${A}comp`, on: true });
    await fireEvent.click(screen.getByTestId("footswitch"));
    expect(set).toHaveBeenLastCalledWith(`${A}comp\\on_off`, "OFF");
    await rerender({ face, power: `${A}comp`, on: false });
    await fireEvent.click(screen.getByTestId("footswitch"));
    expect(set).toHaveBeenLastCalledWith(`${A}comp\\on_off`, "ON");
    await rerender({ face, power: null, on: null });
    expect((screen.getByTestId("footswitch") as HTMLButtonElement).disabled).toBe(true);
    store.editing = false;
    await rerender({ face, power: `${A}comp`, on: true });
    expect((screen.getByTestId("footswitch") as HTMLButtonElement).disabled).toBe(true);
  });

  it("the toggle asks for editing first when it is called with editing off (guarded in the store)", async () => {
    const face = faceFor(store.tree!, `${A}comp`, "Compressor")!;
    const set = vi.spyOn(store, "setValue").mockResolvedValue(undefined as never);
    render(Faceplate, { face, power: `${A}comp`, on: true });
    const btn = screen.getByTestId("footswitch") as HTMLButtonElement;
    store.editing = false;
    btn.disabled = false; // force a click through
    vi.spyOn(store, "requireEditing").mockReturnValue(false);
    await fireEvent.click(btn);
    expect(set).not.toHaveBeenCalled();
  });

  it("an odd number of pedal knobs leaves the last one alone on its row; a big knob and a missing treadle are handled", () => {
    const src = faceFor(store.tree!, `${A}drive`, "Overdrive")!;
    const three: Face = { kind: "pedal", cat: "drive", title: "Overdrive", tag: "DRIVE", knobs: src.knobs.slice(0, 3) };
    const { unmount } = render(Faceplate, { face: three, power: `${A}drive`, on: false });
    expect(document.querySelectorAll(".cell")).toHaveLength(3);
    expect(document.querySelectorAll(".cell.lone")).toHaveLength(1);
    unmount();
    const big: Face = { kind: "pedal", cat: "pitch", title: "Capo", tag: "PITCH", big: true, knobs: [{ path: `${A}drive\\gain`, legend: "SEMITONES" }] };
    const b = render(Faceplate, { face: big, power: null, on: null });
    expect(document.querySelector(".grid.one")).toBeTruthy();
    b.unmount();
    const wah: Face = { kind: "wah", cat: "expr", title: "Wah", tag: "PEDAL", knobs: [], treadle: `${A}nope\\pos` };
    render(Faceplate, { face: wah, power: null, on: null });
    expect(screen.queryByTestId("face-treadle")).toBeNull();
    expect(screen.getByTestId("footswitch")).toBeTruthy(); // no treadle node: the footswitch is shown
  });

  it("a graphic EQ draws its faders and an optional level knob", () => {
    const eq = faceFor(store.tree!, `${A}eq`, "EQ")!;
    const { unmount } = render(Faceplate, { face: eq, power: `${A}eq`, on: true });
    expect(screen.getAllByTestId("face-fader").length).toBeGreaterThan(1);
    expect(document.querySelector(".lvl")?.textContent).toContain("VOL");
    // Labels shortened (1.60k -> 1.6K), the band count in the name, and the cap lamps lit while the block is on.
    expect(screen.getByTestId("faceplate").textContent).toContain("1.6K");
    expect(screen.getByTestId("faceplate").textContent).toMatch(/\d+ band eq/);
    expect(document.querySelectorAll(".fader.dark.lit").length).toBe(screen.getAllByTestId("face-fader").length);
    unmount();
    render(Faceplate, { face: { ...eq, level: `${A}eq\\missing` }, power: `${A}eq`, on: false });
    expect(document.querySelector(".lvl")).toBeNull();
  });
});

describe("MasterCluster", () => {
  it("shows volume and tempo, and Tap forwards to the store", async () => {
    const tap = vi.spyOn(store, "tapTempo").mockImplementation(() => {});
    render(MasterCluster);
    expect(screen.getByTestId("master-tempo").textContent).toMatch(/^\d+\.\d$/);
    await fireEvent.click(screen.getByTestId("tap"));
    expect(tap).toHaveBeenCalled();
  });

  it("shows only the tag after disconnect", async () => {
    await store.disconnect();
    render(MasterCluster);
    expect(screen.getByTestId("master").textContent).toMatch(/^MASTER\s*$/);
  });

  it("without a tempo node only the volume shows; without a volume node only the tempo", () => {
    const t = store.tree!;
    const get = t.get.bind(t);
    const spy = vi.spyOn(t, "get");
    spy.mockImplementation((p: string) => (p.endsWith("tempo_bpm") ? undefined : get(p)));
    const a = render(MasterCluster);
    expect(screen.queryByTestId("tap")).toBeNull();
    expect(screen.getByText("Volume")).toBeTruthy();
    a.unmount();
    spy.mockImplementation((p: string) => (p.endsWith("output\\vol") ? undefined : get(p)));
    render(MasterCluster);
    expect(screen.queryByText("Volume")).toBeNull();
    expect(screen.getByTestId("tap")).toBeTruthy();
  });
});

describe("WriteError", () => {
  it("shows a write error and a notice, each dismissible, and nothing when there are none", async () => {
    render(WriteError);
    expect(screen.queryByTestId("write-error")).toBeNull();
    expect(screen.queryByTestId("notice")).toBeNull();
    store.writeError = "bad value";
    store.notice = "Saved";
    await waitFor(() => expect(screen.getByTestId("write-error").textContent).toContain("Write failed: bad value"));
    await fireEvent.click(screen.getByLabelText("Dismiss error"));
    await fireEvent.click(screen.getByLabelText("Dismiss message"));
    await waitFor(() => expect(screen.queryByTestId("write-error")).toBeNull());
    expect(screen.queryByTestId("notice")).toBeNull();
  });
});
