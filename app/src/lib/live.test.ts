import { describe, expect, it } from "vitest";
import fx from "../../public/tree.json";
import { Tree } from "./model";
import { assignableParams, DEFAULT_KNOBS, FALLBACK_KNOBS, KNOB_CONTROLLERS, bankSwitches, liveKnobs, liveParamPaths, liveSwitchPaths } from "./live";

const full = () => new Tree(fx.nodes as any);
const tiny = (nodes: [string, Record<string, unknown>][]) => new Tree(nodes.map(([path, meta]) => ({ path, meta })));

describe("liveSwitchPaths", () => {
  it("names the on/off of each block in the chain, both halves of the expression block, and nothing the unit lacks", () => {
    const t = full();
    const paths = liveSwitchPaths(t);
    expect(paths).toContain("root\\app\\amp\\on_off");
    expect(paths.every((p) => t.get(p) && p.endsWith("\\on_off"))).toBe(true);
    expect(new Set(paths).size).toBe(paths.length);
    expect(paths.length).toBeLessThanOrEqual(15);
    expect(liveSwitchPaths(tiny([]))).toEqual([]);
  });
});

describe("liveKnobs", () => {
  it("uses the amp defaults when nothing is assigned", () => {
    const t = tiny([["root\\app\\amp", { desc: "Amp", type: "item", item_type: "block" }], ...DEFAULT_KNOBS.map((p) => [p, { type: "float", value: 0 }] as [string, Record<string, unknown>])]);
    const k = liveKnobs(t);
    expect(k.map((x) => x.n)).toEqual([1, 2, 3, 4]);
    expect(k.every((x) => !x.assigned)).toBe(true);
    expect(k.map((x) => x.node?.path)).toEqual([...DEFAULT_KNOBS]);
    expect(k[0].block).toBe("Amp");
    expect(liveParamPaths(t)).toEqual([...DEFAULT_KNOBS]);
    expect(liveParamPaths(full()).length).toBeGreaterThan(0);
  });

  it("prefers a controller link that names a float parameter", () => {
    const t = full();
    t.apply([{ path: `${KNOB_CONTROLLERS[0]}\\lnk2`, value: "root\\app\\gate\\threshold" }]);
    const k = liveKnobs(t)[0];
    expect(k.assigned).toBe(true);
    expect(k.node?.path).toBe("root\\app\\gate\\threshold");
    expect(k.block).toBe("Noise Gate");
  });

  it("ignores links that are empty, not strings, missing or not floats", () => {
    const t = tiny([
      [`${KNOB_CONTROLLERS[0]}\\lnk1`, { value: "" }],
      [`${KNOB_CONTROLLERS[0]}\\lnk2`, { value: 5 }],
      [`${KNOB_CONTROLLERS[0]}\\lnk3`, { value: "root\\nowhere" }],
      [`${KNOB_CONTROLLERS[1]}\\lnk1`, { value: "root\\app\\gate\\on_off" }],
      ["root\\app\\gate\\on_off", { type: "enum", value: "ON" }],
    ]);
    const k = liveKnobs(t);
    expect(k[0].assigned).toBe(false);
    expect(k[1].assigned).toBe(false);
  });

  it("falls back to the eq tone controls when the amp has only gain (the AMP Station)", () => {
    const f = (p: string) => [p, { type: "float", value: 0 }] as [string, Record<string, unknown>];
    const t = tiny([
      ["root\\app\\amp", { desc: "Amp", type: "item", item_type: "hfolder" }],
      ["root\\app\\eq", { desc: "EQ", type: "item", item_type: "hfolder" }],
      f("root\\app\\amp\\gain"), f("root\\app\\eq\\low"), f("root\\app\\eq\\mid"), f("root\\app\\eq\\treble"),
    ]);
    expect(liveParamPaths(t)).toEqual([...FALLBACK_KNOBS]);
    expect(liveKnobs(t).every((k) => !k.assigned)).toBe(true);
    // The PRO's amp keeps its own controls even when it also has an eq folder.
    const pro = full();
    expect(liveParamPaths(pro)).toEqual(liveKnobs(pro).map((k) => k.node?.path).filter(Boolean));
    expect(liveKnobs(pro).slice(0, 3).every((k) => !k.node?.path.startsWith("root\\app\\eq\\"))).toBe(true);
  });

  it("copes with a tree that lacks the default parameters or their block", () => {
    const empty = liveKnobs(tiny([]));
    expect(empty.every((k) => k.node === undefined && k.block === "")).toBe(true);
    expect(liveParamPaths(tiny([]))).toEqual([]);
    const orphan = liveKnobs(tiny([[DEFAULT_KNOBS[0], { type: "float", value: 0 }]]));
    expect(orphan[0].node?.path).toBe(DEFAULT_KNOBS[0]);
    expect(orphan[0].block).toBe("");
  });
});

describe("bankSwitches", () => {
  const list = ["A", "B", "C", "D", "E"];
  const t = tiny([["root\\presets", { value: list }]]);
  it("names the three presets of the current bank", () => {
    const s = bankSwitches(t, "E");
    expect(s.bank).toBe(1);
    expect(s.letter).toBe("B");
    expect(s.buttons).toEqual([{ key: "A", preset: "D" }, { key: "B", preset: "E" }, { key: "C", preset: null }]);
  });
  it("falls back to bank 0 for an unknown preset", () => {
    const s = bankSwitches(t, "zzz");
    expect(s.bank).toBe(0);
    expect(s.letter).toBe("");
    expect(s.buttons.map((b) => b.preset)).toEqual(["A", "B", "C"]);
  });
});

describe("assignableParams", () => {
  it("lists editable floats under root\\app with a block label, the same names and headings as the MIDI pickers, no read-only ones", () => {
    const p = assignableParams(full());
    expect(p.length).toBeGreaterThan(20);
    expect(p.find((x) => x.path === "root\\app\\output\\global_eq\\eq_par\\band_0")).toMatchObject({ label: "Global EQ Band 1", group: "Global EQ" });
    expect(p.find((x) => x.path === "root\\app\\gate\\threshold")?.label).toContain("Noise Gate");
    expect(p.every((x) => x.path.startsWith("root\\app\\") && !x.path.includes("\\_"))).toBe(true);
  });
});

describe("a unit with one footswitch", () => {
  it("has no banks, letters or footswitch buttons", () => {
    const t = full();
    expect(bankSwitches(t, "Arena Rock Stereo - CR").banked).toBe(true);
    t.apply([{ path: "root\\sys\\_name", value: "StompStation Core" }]);
    const b = bankSwitches(t, "Arena Rock Stereo - CR");
    expect(b).toEqual({ banked: false, bank: 0, letter: "", buttons: [] });
  });
});
