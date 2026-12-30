/**
 * Which writes may go to a real pedal (USB/Bluetooth). Mirrors `stomp_core::policy` in Rust, which is
 * the authority; this copy lets the UI explain "simulator only on this connection" instead of failing.
 * Most kinds were enabled after a controlled test on a pedal, some on the project owner's decision ahead of one
 * (2026-12-28); docs/write-policy.md says which. Still refused: installing firmware, MIDI test messages, Live knob
 * assignment, Settings actions, and `root\sys` values other than the Wi-Fi name and password.
 */
import { t, type MessageKey } from "./i18n.svelte";

export type WriteKind = "value" | "chain" | "model" | "presetSelect" | "presetSave" | "presetMove" | "presetStore" | "presetStoreAt" | "presetNew" | "presetDelete" | "knobAssign" | "controllerAssign" | "midiSend" | "modelUpload" | "modelEdit" | "irUpload" | "presetImport" | "firmwareUpdate" | "liveEffect" | "action" | "unlock" | "levelMatch" | "presetRename" | "lockPassword";

export const HEADPHONES = "root\\settings\\misc\\headp"; // enabled 2026-12-08 after a controlled USB write test
/** The PRO's two input digital gains: enabled 2026-12-28 after a controlled USB write test of each. An AMP Station's (under in1, in2) are untried. */
export const INPUT_GAINS = ["root\\settings\\input\\gain1", "root\\settings\\input\\gain2"];
/** Pedal-wide settings enabled 2026-12-28 on the project owner's decision, none tried on a pedal (`UNTRIED_SETTINGS` in Rust). */
export const UNTRIED_SETTINGS = [
  "root\\settings\\misc\\lift", "root\\settings\\misc\\encoder", "root\\settings\\misc\\midi_a", "root\\settings\\ctrl\\tev", "root\\settings\\ctrl\\hlv",
  "root\\settings\\input\\in1\\gain1", "root\\settings\\input\\in1\\pad1", "root\\settings\\input\\in2\\gain2", "root\\settings\\input\\in2\\pad2",
];
/** A global controller's source, learn switch or CC address; its links are written only by the assign function. */
export const isGlobalControllerSetting = (path: string) => /^root\\settings\\misc\\ctl\d+\\(src|lrn|opt1_address)$/i.test(path);
export const TUNER_ON = "root\\settings\\tuner\\on_off";
export const TUNER_REF = "root\\settings\\tuner\\tuner\\ref";

/** The only `root\sys` nodes allowed on a pedal: the Wi-Fi network name and password. */
/** The Wi-Fi settings folder: a unit without it (an AMP Station) cannot be on the network. */
export const WIFI_SETTINGS = "root\\sys\\wifi";
export const WIFI_SSID = "root\\sys\\wifi\\ssid";
export const WIFI_PASSWORD = "root\\sys\\wifi\\password";
/** The pedal's lock password. Setting or removing it is the "lockPassword" kind: USB and Wi-Fi only, since the app cannot
 * unlock a pedal over Bluetooth, and with Development features on (checked by the card and the backend). */
export const LOCK_PASSWORD = "root\\sys\\pwd";

/** The loaded preset's footswitch LED colour, an ordinary value: confirmed on a pedal over USB 2026-12-28. */
export const PRESET_COLOR = "root\\app\\output\\pst\\color";
/** The lists firmware 2.5.3 added. Editing them is allowed but untried on a pedal, unlike the amp, drive and IR lists. */
export const PNAM_AMP_LIST = "root\\pnam_list";
export const PNAM_DRIVE_LIST = "root\\pnam_drive";
export const VXAMP_LIST = "root\\vxamp_list";

const under = (path: string, base: string) => {
  const p = path.toLowerCase();
  return p === base || p.startsWith(`${base}\\`);
};

const WHAT: Record<Exclude<WriteKind, "value" | "presetSelect" | "chain" | "presetSave" | "presetStore" | "presetDelete" | "presetMove" | "presetStoreAt" | "presetNew" | "controllerAssign" | "model" | "modelUpload" | "modelEdit" | "unlock" | "presetRename" | "presetImport" | "levelMatch" | "liveEffect">, MessageKey> = {
  knobAssign: "editor.sim.knobAssign",
  midiSend: "editor.sim.midiSend",
  irUpload: "editor.sim.irUpload",
  firmwareUpdate: "editor.sim.firmwareUpdate",
  action: "editor.sim.action",
  lockPassword: "editor.sim.lockPassword",
};

/** `null` if the write may be sent over `source`, otherwise the reason to show the user. */
export function hardwareBlock(source: string | null, kind: WriteKind, path = ""): string | null {
  if (source === "sim" || source === null) return null;
  const no = (key: MessageKey) => t(key);
  if (kind === "unlock") return null; // proving a locked pedal's password is a login, not a write (enabled 2026-12-22, pending a hardware test; see write-policy.md)
  if (kind === "lockPassword") return source === "ble" ? no(WHAT.lockPassword) : null;
  if (kind === "presetImport" || kind === "levelMatch") return null; // series of writes allowed one at a time; the runs are untried on a pedal (enabled 2026-12-28)
  if (kind === "liveEffect") return null; // the way past Live's editing lock: confirmed over USB 2026-12-30 (EQ values, and an amp capture with its settings)
  if (kind === "presetRename") return null; // confirmed over USB 2026-12-28 on a throwaway preset
  if (kind === "presetSelect" || kind === "irUpload") return null; // IR upload confirmed over USB 2026-12-06
  if (kind === "model" || kind === "modelUpload" || kind === "modelEdit") return null; // modelEdit (rename, delete, reorder): confirmed over USB 2026-12-09 on the amp, IR and drive lists // model select and NAM upload confirmed over USB 2026-12-09
  if (kind === "chain" || kind === "presetSave" || kind === "presetStore" || kind === "presetDelete" || kind === "presetMove" || kind === "presetStoreAt" || kind === "presetNew" || kind === "controllerAssign") return null; // controllerAssign: confirmed over USB 2026-12-06, written only by the assign function (plain writes to a controller stay blocked below)
  if (kind !== "value") return no(WHAT[kind]);
  if (path === TUNER_ON || path === TUNER_REF || path.toLowerCase() === HEADPHONES || INPUT_GAINS.includes(path.toLowerCase()) || UNTRIED_SETTINGS.includes(path.toLowerCase()) || isGlobalControllerSetting(path)) return null;
  if (/\\ctl\d+\\/i.test(path)) return no("editor.sim.controllers");
  if (under(path, "root\\app\\router") || under(path, "root\\app\\preset")) return no("editor.sim.router");
  if (under(path, "root\\app")) return null;
  if (path.toLowerCase() === WIFI_SSID || path.toLowerCase() === WIFI_PASSWORD) return null;
  if (under(path, "root\\sys")) return no("editor.sim.system");
  if (under(path, "root\\settings")) return no("editor.sim.settings");
  return no("editor.sim.outside");
}

/** True when a write of this kind/path may be sent on `source`. */
export const hardwareWritable = (source: string | null, kind: WriteKind, path = "") => hardwareBlock(source, kind, path) === null;
