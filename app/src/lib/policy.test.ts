import { describe, expect, it } from "vitest";
import { PNAM_AMP_LIST, PNAM_DRIVE_LIST, PRESET_COLOR, VXAMP_LIST, hardwareBlock, hardwareWritable, TUNER_ON, TUNER_REF, HEADPHONES, INPUT_GAINS, LOCK_PASSWORD, UNTRIED_SETTINGS } from "./policy";

describe("hardware write policy (mirrors stomp_core::policy)", () => {
  it("the simulator may write anything", () => {
    expect(hardwareWritable("sim", "chain")).toBe(true);
    expect(hardwareWritable("sim", "value", "root\\sys\\key")).toBe(true);
  });
  it("USB and Bluetooth only get the enabled writes", () => {
    for (const src of ["usb", "ble"]) {
      for (const p of ["root\\app\\gate\\on_off", "root\\app\\output\\vol", "root\\app\\output\\tempo_bpm", TUNER_ON, TUNER_REF, HEADPHONES, ...INPUT_GAINS, ...UNTRIED_SETTINGS, "root\\settings\\misc\\ctl3\\src", "root\\settings\\misc\\ctl4\\lrn", "root\\settings\\misc\\ctl5\\opt1_address"])
        expect(hardwareWritable(src, "value", p), p).toBe(true);
      expect(hardwareWritable(src, "presetSelect")).toBe(true);
      expect(hardwareWritable(src, "chain")).toBe(true);
      expect(hardwareWritable(src, "presetSave")).toBe(true);
      expect(hardwareWritable(src, "presetMove")).toBe(true); // between stored presets, confirmed 2026-12-05
      expect(hardwareBlock(src, "action")).toMatch(/simulator only on this connection/);
      expect(hardwareWritable(src, "model")).toBe(true); // confirmed over USB 2026-12-09
      for (const l of ["root\\nam_amp", "root\\ir_list", "root\\nam_drive"]) expect(hardwareBlock(src, "modelEdit", l), l).toBeNull(); // rename, delete, reorder: confirmed over USB 2026-12-09 on all three lists
      for (const p of ["root\\sys\\wifi\\ssid", "root\\sys\\wifi\\password", "ROOT\\SYS\\WIFI\\SSID"])
        expect(hardwareWritable(src, "value", p), p).toBe(true);
      for (const p of ["root\\app\\router", "root\\app\\preset", "root\\sys\\key", "root\\sys\\wifi\\state", "root\\sys\\wifi", "root\\settings\\misc\\x", "root\\settings\\misc\\ctl3\\lnk1\\lnk", "root\\settings\\misc\\ctl3\\_st", "root\\settings\\misc\\factory", "root\\settings\\tuner\\tuner\\lvl", "root\\presets"])
        expect(hardwareWritable(src, "value", p), p).toBe(false);
    }
  });
});

describe("knob assignment and preset store", () => {
  it("are simulator only, and controller links cannot be written as plain values on a pedal", () => {
    expect(hardwareBlock("sim", "knobAssign")).toBeNull();
    expect(hardwareBlock("sim", "controllerAssign")).toBeNull();
    expect(hardwareBlock("sim", "firmwareUpdate")).toBeNull();
    for (const src of ["usb", "ble", "wifi"]) {
      expect(hardwareBlock(src, "knobAssign")).toContain("simulator only");
      expect(hardwareBlock(src, "controllerAssign")).toBeNull(); // confirmed over USB 2026-12-06 (a plain value write inside a controller stays blocked, below)
      expect(hardwareBlock(src, "presetStoreAt")).toBeNull(); // save as into a chosen empty slot, confirmed 2026-12-05
      expect(hardwareBlock(src, "presetStore")).toBeNull(); // save as into the first empty slot, confirmed 2026-12-05
      expect(hardwareBlock(src, "presetDelete")).toBeNull(); // delete, confirmed 2026-12-05
      expect(hardwareBlock(src, "presetNew")).toBeNull(); // a blank new preset, confirmed 2026-12-05
      expect(hardwareBlock(src, "midiSend")).toContain("simulator only");
      expect(hardwareBlock(src, "liveEffect")).toBeNull(); // confirmed over USB 2026-12-30
      expect(hardwareBlock(src, "firmwareUpdate")).toContain("simulator only"); // our sender is untried on a pedal (the wire format was recorded from VoidX 2026-12-08)
      expect(hardwareBlock(src, "modelUpload")).toBeNull(); // `.nam` upload confirmed over USB 2026-12-09
      expect(hardwareBlock(src, "irUpload")).toBeNull(); // confirmed over USB 2026-12-06
      expect(hardwareBlock(src, "value", "root\\app\\output\\pst\\ctl1\\lnk1")).toContain("simulator only");
      for (const leaf of ["src", "opt1_address", "lnk2\\lnk", "lnk3\\max"]) expect(hardwareBlock(src, "value", `root\\app\\output\\pst\\ctl2\\${leaf}`), leaf).toContain("simulator only");
    }
    expect(hardwareBlock("usb", "value", "root\\app\\gate\\threshold")).toBeNull();
  });
});

describe("preset rename, preset colour and the 2.5.3 lists", () => {
  it("rename and colour are allowed (confirmed over USB 2026-12-28), the lists are allowed but untried", () => {
    expect(hardwareBlock("sim", "presetRename")).toBeNull();
    expect(hardwareBlock("sim", "value", PRESET_COLOR)).toBeNull();
    for (const src of ["usb", "ble", "wifi"]) {
      expect(hardwareBlock(src, "presetRename")).toBeNull();
      expect(hardwareBlock(src, "value", PRESET_COLOR)).toBeNull();
      for (const l of [PNAM_AMP_LIST, PNAM_DRIVE_LIST, VXAMP_LIST]) expect(hardwareBlock(src, "modelEdit", l), l).toBeNull(); // enabled 2026-12-28
      expect(hardwareBlock(src, "presetImport")).toBeNull();
      expect(hardwareBlock(src, "levelMatch")).toBeNull();
    }
  });
});

describe("pedal lock", () => {
  it("allows unlocking, and changing the password except over Bluetooth, but never as a plain value", () => {
    expect(hardwareBlock("sim", "unlock")).toBeNull();
    for (const src of ["usb", "ble", "wifi"]) {
      expect(hardwareBlock(src, "unlock")).toBeNull(); // a login, not a write: enabled 2026-12-22
      expect(hardwareBlock(src, "value", LOCK_PASSWORD)).toContain("simulator only"); // only the lockPassword kind may write it
      if (src === "ble") expect(hardwareBlock(src, "lockPassword")).toContain("USB or Wi-Fi"); else expect(hardwareBlock(src, "lockPassword")).toBeNull();
    }
  });
});

describe("effect templates", () => {
  it("have no gate of their own: a recall is ordinary block values, allowed on a pedal, and controller links stay refused", () => {
    for (const src of ["usb", "ble", "wifi"]) {
      expect(hardwareBlock(src, "value", "root\\app\\delay\\time")).toBeNull();
      expect(hardwareBlock(src, "chain")).toBeNull();
      expect(hardwareBlock(src, "value", "root\\app\\output\\pst\\ctl1\\src")).toContain("simulator only");
    }
  });
});
