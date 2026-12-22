/**
 * Which writes may go to a real pedal (USB/Bluetooth). Mirrors `stomp_core::policy` in Rust, which is
 * the authority; this copy lets the UI explain "simulator only on this connection" instead of failing.
 * Allowed on hardware: block parameters and on/off (`root\app\…`, including the global volume and
 * tempo), preset select, the tuner's power and reference, and chain edits (including parallel
 * links, stored as `p`) and saving the current preset. Everything else is simulator-only until the user
 * opts in per capability.
 */
import { t, type MessageKey } from "./i18n.svelte";

export type WriteKind = "value" | "chain" | "model" | "presetSelect" | "presetSave" | "presetMove" | "presetStore" | "presetStoreAt" | "presetNew" | "presetDelete" | "knobAssign" | "controllerAssign" | "midiSend" | "modelUpload" | "modelEdit" | "irUpload" | "presetImport" | "firmwareUpdate" | "action" | "unlock";

export const HEADPHONES = "root\\settings\\misc\\headp"; // enabled 2026-12-08 after a controlled USB write test
export const TUNER_ON = "root\\settings\\tuner\\on_off";
export const TUNER_REF = "root\\settings\\tuner\\tuner\\ref";

/** The only `root\sys` nodes allowed on a pedal: the Wi-Fi network name and password. */
/** The Wi-Fi settings folder: a unit without it (an AMP Station) cannot be on the network. */
export const WIFI_SETTINGS = "root\\sys\\wifi";
export const WIFI_SSID = "root\\sys\\wifi\\ssid";
export const WIFI_PASSWORD = "root\\sys\\wifi\\password";
/** The pedal's lock password. Setting or removing it is simulator only, refused below with the rest of `root\sys`;
 * unlocking a locked pedal (the "unlock" kind) is allowed on hardware (a login, not a write). */
export const LOCK_PASSWORD = "root\\sys\\pwd";

const under = (path: string, base: string) => {
  const p = path.toLowerCase();
  return p === base || p.startsWith(`${base}\\`);
};

const WHAT: Record<Exclude<WriteKind, "value" | "presetSelect" | "chain" | "presetSave" | "presetStore" | "presetDelete" | "presetMove" | "presetStoreAt" | "presetNew" | "controllerAssign" | "model" | "modelUpload" | "modelEdit" | "unlock">, MessageKey> = {
  knobAssign: "editor.sim.knobAssign",
  midiSend: "editor.sim.midiSend",
  irUpload: "editor.sim.irUpload",
  presetImport: "editor.sim.presetImport",
  firmwareUpdate: "editor.sim.firmwareUpdate",
  action: "editor.sim.action",
};

/** `null` if the write may be sent over `source`, otherwise the reason to show the user. */
export function hardwareBlock(source: string | null, kind: WriteKind, path = ""): string | null {
  if (source === "sim" || source === null) return null;
  const no = (key: MessageKey) => t(key);
  if (kind === "unlock") return null; // proving a locked pedal's password is a login, not a write (enabled 2026-12-22, pending a hardware test; see write-policy.md)
  if (kind === "presetSelect" || kind === "irUpload") return null; // IR upload confirmed over USB 2026-12-06
  if (kind === "model" || kind === "modelUpload" || kind === "modelEdit") return null; // modelEdit (rename, delete, reorder): confirmed over USB 2026-12-09 on the amp, IR and drive lists // model select and NAM upload confirmed over USB 2026-12-09
  if (kind === "chain" || kind === "presetSave" || kind === "presetStore" || kind === "presetDelete" || kind === "presetMove" || kind === "presetStoreAt" || kind === "presetNew" || kind === "controllerAssign") return null; // controllerAssign: confirmed over USB 2026-12-06, written only by the assign function (plain writes to a controller stay blocked below)
  if (kind !== "value") return no(WHAT[kind]);
  if (path === TUNER_ON || path === TUNER_REF || path.toLowerCase() === HEADPHONES) return null;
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
