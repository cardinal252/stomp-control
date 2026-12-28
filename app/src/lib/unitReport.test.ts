import { describe, it, expect } from "vitest";
import { Tree, type RawNode } from "./model";
import { buildUnitReport, nodeLine, reportFileName, safeValue, REDACTED } from "./unitReport";

const SECRETS = ["AAAA-BBBB-LICENCE-KEY-1234", "hunter2-pedal-pw", "MyHomeNetwork", "wifi-pass-9", "ABCDEF0123456789ABCDEF012345", "My Secret Alias", "Song For Anna"];

function tree(name = "StompStation CORE"): Tree {
  const n = (path: string, meta: Record<string, unknown>): RawNode => ({ path, meta });
  return new Tree([
    n("root\\sys\\_name", { desc: "Name", value: name, type: "item", def: "VoidX Device" }),
    n("root\\sys\\_ver", { desc: "Version", value: "1.1.2", type: "item" }),
    n("root\\sys\\_arch", { desc: "Arch", value: "CM4", type: "item" }),
    n("root\\sys\\_id", { desc: "Id", value: SECRETS[4], type: "item", def: SECRETS[4] }),
    n("root\\sys\\_license", { desc: "License", value: "sscore", type: "item" }),
    n("root\\sys\\key", { desc: "Key", value: SECRETS[0], type: "item" }),
    n("root\\sys\\pwd", { desc: "Password", value: SECRETS[1], type: "item" }),
    n("root\\sys\\alias", { desc: "Alias", value: SECRETS[5], type: "item" }),
    n("root\\sys\\wifi", { desc: "WiFi", value: "", type: "item" }),
    n("root\\sys\\wifi\\ssid", { desc: "SSID", value: SECRETS[2], type: "item" }),
    n("root\\sys\\wifi\\password", { desc: "Password", value: SECRETS[3], type: "item" }),
    n("root\\sys\\wifi\\state", { desc: "State", value: "DISCONNECTED", type: "item" }),
    n("root\\presets", { desc: "Presets", value: [SECRETS[6], "Another"] }),
    n("root\\app\\preset", { desc: "Preset", value: SECRETS[6], type: "plist", ref: "root\\presets" }),
    n("root\\app\\router", { desc: "Router", value: [["a", "s", "b"]], type: "router" }),
    n("root\\settings\\misc\\fsw_mode", { desc: "Footswitch mode", value: "A-B-C", type: "enum", options: ["A-B-C", "Step"] }),
  ]);
}

describe("unit report", () => {
  it("never contains a private value", () => {
    const text = buildUnitReport({ tree: tree(), source: "usb", appVersion: "0.9.6", note: "hello" });
    for (const s of SECRETS) expect(text).not.toContain(s);
  });

  it("keeps what is needed to support the unit", () => {
    const text = buildUnitReport({ tree: tree(), source: "usb", appVersion: "0.9.6", note: "no sound on out 2" });
    expect(text).toContain("unit name: StompStation CORE");
    expect(text).toContain("firmware: 1.1.2");
    expect(text).toContain("licence code: sscore");
    expect(text).toContain("1 footswitch\n");
    expect(text).toContain("no sound on out 2");
    expect(text).toContain('root\\settings\\misc\\fsw_mode:{"desc":"Footswitch mode","value":"A-B-C"');
    expect(text).toContain("DISCONNECTED");
    expect(text).toContain("settings\\misc\\out_mode"); // listed as missing from this fake unit
  });

  it("says why each skipped line could not be read, and leaves out secret paths", () => {
    const skipped = ["root\\assign1", "root\\sys\\key"];
    const skipReasons = ['expected `,` or `}` in "value", column 40 of 90', "EOF while parsing a string, column 9 of 9"];
    const text = buildUnitReport({ tree: tree(), source: "usb", skipped, skipReasons });
    expect(text).toContain('- root\\assign1: expected `,` or `}` in "value", column 40 of 90');
    expect(text).not.toContain("- root\\sys\\key");
    // reasons that do not line up fall back to the paths alone
    expect(buildUnitReport({ tree: tree(), source: "usb", skipped, skipReasons: [] })).toContain("(paths only): root\\assign1");
  });

  it("keeps 'nothing set' visible and treats an odd licence value as a key", () => {
    expect(safeValue({ path: "root\\sys\\pwd", value: "" })).toBe("");
    expect(safeValue({ path: "root\\sys\\pwd", value: "x" })).toBe(REDACTED);
    expect(safeValue({ path: "root\\sys\\_license", value: "sspro" })).toBe("sspro");
    expect(safeValue({ path: "root\\sys\\_license", value: "XXXX-YYYY-ZZZZ-1234" })).toBe(REDACTED);
    expect(safeValue({ path: "root\\app\\reverb\\mix", value: 0.5 })).toBe(0.5);
  });

  it("names the file after the unit and firmware, with no id", () => {
    expect(reportFileName(tree())).toBe("stompstation-core-1.1.2-report.txt");
    expect(reportFileName(tree("StompStation PRO"))).toBe("stompstation-pro-1.1.2-report.txt");
  });

  it("still makes a report, and a file name, for a unit that answered almost nothing", () => {
    const empty = new Tree([]);
    const text = buildUnitReport({ tree: empty, source: null });
    for (const line of ["app: unknown\n", "connected over: unknown", "unit name: (not reported)", "firmware: (not reported)", "hardware: (not reported)", "nodes: 0"]) expect(text).toContain(line);
    expect(text).not.toContain("note from the user");
    expect(reportFileName(empty)).toBe("unit-report.txt");
    // what the unit said for `info` is used when its tree has no name
    const info = { name: "StompStation", version: "2.5.3 (beta)/x" };
    const named = buildUnitReport({ tree: empty, source: "wifi", info, platform: "macOS", problems: ["browse timed out"] });
    for (const line of ["unit name: StompStation", "app: unknown (macOS)", "- browse timed out"]) expect(named).toContain(line);
    expect(reportFileName(empty, info)).toBe("stompstation-2.5.3betax-report.txt");
    expect(reportFileName(empty, { name: "***", version: "" })).toBe("unit-report.txt");
  });

  it("cuts a long list of unreadable lines short, with or without the reasons", () => {
    const skipped = Array.from({ length: 201 }, (_, i) => `root\\x${i}`);
    const why = buildUnitReport({ tree: tree(), source: "usb", skipped, skipReasons: skipped.map(() => "bad") });
    expect(why).toContain("- root\\x199: bad\n- ...");
    expect(why).not.toContain("root\\x200");
    const paths = buildUnitReport({ tree: tree(), source: "usb", skipped });
    expect(paths).toContain("root\\x199 ...");
    expect(paths).not.toContain("root\\x200");
  });

  it("hides a preset name held as text and a secret's default", () => {
    expect(safeValue({ path: "root\\app\\preset", value: "Song For Anna" })).toBe("(preset name removed)");
    expect(safeValue({ path: "root\\app\\preset", value: "" })).toBe("");
    expect(safeValue({ path: "root\\presets", value: ["Song For Anna", "B"] })).toEqual(["preset 1", "preset 2"]);
    const line = nodeLine(new Tree([{ path: "root\\sys\\pwd", meta: { desc: "Password", value: "", def: "hunter2" } }]).get("root\\sys\\pwd")!);
    expect(line).not.toContain("hunter2");
  });
});
