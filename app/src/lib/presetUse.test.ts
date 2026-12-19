import { describe, it, expect } from "vitest";
import { Tree, type RawNode } from "./model";
import { presetsUsing, presetUseList, presetsWithMissing } from "./presetUse";

const n = (path: string, meta: Record<string, unknown>): RawNode => ({ path, meta });

function tree(used?: Record<string, unknown>, name = "StompStation PRO"): Tree {
  return new Tree([
    n("root\\sys\\_name", { type: "item", value: name }),
    n("root\\presets", { type: "list", item_type: "pst_pst", count: 6, value: ["Clean", "Lead", "", "Ambient", "Crunch", "Solo"], ...(used ? { used, group: 3 } : {}) }),
    n("root\\nam_amp", { type: "list", item_type: "nam", value: ["Brit", "Cali", ""] }),
    n("root\\ir_list", { type: "list", item_type: "wav_48000", value: ["4x12", "2x12"] }),
    n("root\\app\\amp\\model", { type: "plist", ref: "root\\nam_amp", value: "Brit" }),
    n("root\\app\\ir\\ir", { type: "plist", ref: "root\\ir_list", value: "4x12" }),
    n("root\\app\\ir\\ir2\\ir", { type: "plist", ref: "root\\ir_list", value: "2x12" }),
  ]);
}

const USED = {
  "root\\app\\amp\\model": ["Brit", "Cali", "Brit", "Brit", "", "Cali"],
  "root\\app\\ir\\ir": ["4x12", "4x12", "", "2x12", "", ""],
  "root\\app\\ir\\ir2\\ir": ["2x12", "", "", "4x12", "", ""],
};

describe("presets using a model (firmware 2.5.3 `used`)", () => {
  it("lists the stored presets that use a model, numbered as the app numbers them", () => {
    expect(presetsUsing(tree(USED), "root\\nam_amp", "Brit")).toEqual([
      { index: 0, label: "01A", name: "Clean" },
      // slot 2 is an empty preset slot, so it is left out even though `used` names a model there
      { index: 3, label: "02A", name: "Ambient" },
    ]);
    expect(presetsUsing(tree(USED), "root\\nam_amp", "Cali")?.map((u) => u.label)).toEqual(["01B", "02C"]);
    expect(presetsUsing(tree(USED, "StompStation CORE"), "root\\nam_amp", "Cali")?.map((u) => u.label)).toEqual(["02", "06"]);
  });

  it("counts a preset once when both cab IRs use the same IR", () => {
    expect(presetsUsing(tree(USED), "root\\ir_list", "4x12")?.map((u) => u.index)).toEqual([0, 1, 3]);
  });

  it("says nothing (null) when the unit does not report it, and none when no preset uses the model", () => {
    expect(presetsUsing(tree(), "root\\nam_amp", "Brit")).toBeNull();
    expect(presetsUsing(null, "root\\nam_amp", "Brit")).toBeNull();
    expect(presetsUsing(tree(USED), "root\\nam_drive", "Brit")).toBeNull(); // no drive picker in `used` here
    expect(presetsUsing(tree(USED), "root\\nam_amp", "Unused")).toEqual([]);
    expect(presetsUsing(tree(USED), "root\\nam_amp", "")).toEqual([]);
    expect(presetsUsing(tree({ "root\\app\\amp\\model": "x" }), "root\\nam_amp", "Brit")).toBeNull();
  });

  it("reads it from root\\app\\preset too, where a Core 1.0.8 puts it", () => {
    const t = tree(undefined, "StompStation CORE");
    t.nodes.set("root\\app\\preset", { path: "root\\app\\preset", name: "preset", desc: "Preset", type: "plist", itemType: "", value: "Clean", meta: { type: "plist", ref: "root\\presets", used: USED } });
    expect(presetsUsing(t, "root\\nam_amp", "Cali")?.map((u) => u.index)).toEqual([1, 5]);
    expect(presetsWithMissing(t, "root\\ir_list")).toEqual([]);
  });

  it("writes a short list for a tooltip or prompt", () => {
    const uses = presetsUsing(tree(USED), "root\\ir_list", "4x12")!;
    expect(presetUseList(uses)).toBe("01A Clean, 01B Lead, 02A Ambient");
    expect(presetUseList(uses, 2)).toBe("01A Clean, 01B Lead, …");
  });
});

describe("presets naming a model the pedal no longer has", () => {
  it("lists each stored preset and missing name once, in slot order", () => {
    const used = {
      "root\\app\\amp\\model": ["Brit", "Gone Amp", "Gone Amp", "Brit", "", "Cali"],
      "root\\app\\ir\\ir": ["Old IR", "4x12", "", "2x12", "", ""],
      "root\\app\\ir\\ir2\\ir": ["Old IR", "", "", "Other IR", "", ""],
    };
    // slot 2 has no stored preset, so its stale name is left out
    expect(presetsWithMissing(tree(used), "root\\nam_amp")).toEqual([{ index: 1, label: "01B", name: "Lead", model: "Gone Amp" }]);
    expect(presetsWithMissing(tree(used), "root\\ir_list")?.map((m) => `${m.label} ${m.model}`)).toEqual(["01A Old IR", "02A Other IR"]);
    expect(presetsWithMissing(tree(USED), "root\\nam_amp")).toEqual([]);
    expect(presetsWithMissing(tree(), "root\\nam_amp")).toBeNull();
    expect(presetsWithMissing(tree(USED), "root\\nam_drive")).toBeNull();
  });
});
