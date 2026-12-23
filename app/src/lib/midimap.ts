// What the pedal listens to over MIDI, read from its tree: control changes (CC) that switch blocks or set
// the volume, program changes (PC) per preset, and the clock that sets the tempo. Read-only: the writes are
// not confirmed on a real pedal, and `root\_ccN` / `root\cpst` are outside what the hardware gate allows.
import { blockName } from "./blocks";
import { t as tr } from "./i18n.svelte";
import { footswitchCount, isEditable, presetLabel, type Node, type Tree } from "./model";

export interface CcRow { cc: number; target: string; path: string }
export interface PcRow { preset: string; program: number }
export interface ControllerLinkRow { slot: number; path: string; target: string; min: number; max: number }
/** `source` is "" when the pedal reports something that is not one of the two sources; `cc` is null when it is not 32-127. */
export interface Controller { path: string; label: string; source: string; cc: number | null; links: ControllerLinkRow[] }
export interface MidiMap { channel: string | null; cc: CcRow[]; controllers: Controller[]; pc: PcRow[]; clock: string | null }

const APP = "root\\app\\";
const titleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, " ");

const OUTPUT = `${APP}output`;
const GLOBAL_EQ = `${OUTPUT}\\global_eq`;

/** The block's name, the same whatever the preset holds and different for every block: the two Mod Engines say which
 *  one they are (their mode alone reads "Chorus" twice), the graphic EQ is not just "EQ" (there is a Global and a
 *  Parametric one too), and a second instance gets " 2" (Delay and Delay 2). */
function blockLabel(t: Tree, blockPath: string): string {
  const k = blockPath.slice(APP.length);
  if (k === "mod" || k === "mod_pre") {
    const mode = t.get(`${blockPath}\\mode`)?.value;
    const base = k === "mod" ? "Mod" : "Mod Pre";
    return typeof mode === "string" && mode ? `${base} (${mode})` : base;
  }
  if (k === "exp") return t.get(blockPath)?.desc ?? "Expression"; // Volume and Wah are folders inside it
  const name = (p: string) => (/\\eq2?$/.test(p) ? t.get(p)?.desc ?? blockName(t, p) : blockName(t, p));
  const m = /^(.*\\[^\\]*\D)2$/.exec(blockPath);
  return m && t.get(m[1]) && name(m[1]) === name(blockPath) ? `${name(blockPath)} 2` : name(blockPath);
}

/** The heading a target is listed under: "Global", "Global EQ", "Preset", or its block's name. */
export function midiTargetGroup(t: Tree, path: string): string {
  if (path === GLOBAL_EQ || path.startsWith(`${GLOBAL_EQ}\\`)) return "Global EQ";
  if (path.startsWith(`${OUTPUT}\\pst\\`)) return tr("prefs.target.groupPreset");
  if (!path.startsWith(APP) || path.startsWith(`${OUTPUT}\\`)) return tr("prefs.target.groupGlobal");
  return blockLabel(t, APP + path.slice(APP.length).split("\\")[0]);
}

/** "Overdrive on/off", "Global EQ Band 1", "Delay 2 · Modulation Depth": a person's name for a MIDI target path. Always
 *  starts with the block (or Global EQ), since the pedal reuses folder names: "Parametric EQ" is a folder of both the
 *  Global EQ and the Parametric EQ block. */
export function midiTargetName(t: Tree, path: string): string {
  if (path === "root\\pst_up") return tr("prefs.target.nextPreset");
  if (path === "root\\pst_down") return tr("prefs.target.prevPreset");
  if (path === "root\\settings\\tuner\\on_off") return tr("prefs.target.tuner");
  if (path === `${OUTPUT}\\vol`) return tr("prefs.target.volume");
  if (path === `${OUTPUT}\\tempo_bpm`) return tr("chrome.bar.globalTempo");
  if (path === `${OUTPUT}\\pst\\level`) return tr("chrome.bar.presetLevel");
  if (path === `${OUTPUT}\\pst\\tmp`) return tr("chrome.bar.presetTempo");
  const band = /^root\\app\\([^\\]+)\\eq_nbands\\band_\d+$/.exec(path);
  if (band && t.get(path)) return tr("prefs.target.band", { block: blockLabel(t, APP + band[1]), name: t.get(path)!.desc });
  if (!path.startsWith(APP)) return t.get(path)?.desc ?? path;
  const parts = path.slice(APP.length).split("\\");
  const leaf = parts[parts.length - 1];
  const what = leaf === "on_off" ? tr("prefs.target.onOff") : t.get(path)?.desc ?? titleCase(leaf);
  const inGlobalEq = path.startsWith(`${GLOBAL_EQ}\\`);
  const head = inGlobalEq ? "Global EQ" : blockLabel(t, APP + parts[0]);
  const owner = [head];
  for (let i = inGlobalEq ? 2 : 1; i < parts.length - 1; i++) {
    if (parts[i] === "eq_par" || parts[i] === "eq_nbands") continue; // the EQ's own bands: the folder adds nothing
    const name = t.get(APP + parts.slice(0, i + 1).join("\\"))?.desc ?? titleCase(parts[i]);
    if (name !== what && name !== owner[owner.length - 1]) owner.push(name); // "Time" holding "Time"
  }
  if (parts[0] === "exp" && owner.length > 1) owner.shift(); // "Wah Position", not "Expression · Wah Position"
  return tr("prefs.target.owner", { owner: owner.join(" · "), what });
}

/** Slot index to the pedal's preset name: 3 per bank, A, B, C. */
export const presetSlotName = (i: number, per: 1 | 3 = 3) => presetLabel(i, per);

export function midiMap(t: Tree): MidiMap {
  const ctrls = [...t.nodes.values()].filter((n: Node) => n.type === "ctrl");
  const cc: CcRow[] = ctrls
    .filter((n) => n.meta.src === "midicc" && typeof n.meta.ref === "string")
    .map((n) => ({ cc: Number(n.value), target: midiTargetName(t, String(n.meta.ref)), path: n.path }))
    .filter((r) => Number.isFinite(r.cc))
    .sort((a, b) => a.cc - b.cc);
  const pcNode = ctrls.find((n) => n.meta.src === "midipc");
  const pc: PcRow[] = Array.isArray(pcNode?.value)
    ? (pcNode!.value as number[]).map((program, i) => ({ preset: presetSlotName(i, footswitchCount(t)), program })).filter((r, i) => i === 0 || r.program !== 0)
    : [];
  const clk = ctrls.find((n) => n.meta.src === "midick");
  return {
    channel: t.get("root\\settings\\misc\\midi_a")?.value?.toString() ?? null,
    cc, pc, controllers: controllers(t).filter((c) => c.source === "MIDI CC" && c.links.length),
    clock: clk && typeof clk.meta.ref === "string" ? midiTargetName(t, String(clk.meta.ref)) : null,
  };
}

const num = (t: Tree, path: string, d: number) => { const v = Number(t.get(path)?.value); return Number.isFinite(v) && t.get(path) ? v : d; };

/**
 * The pedal's six controllers (3 global, 3 per preset). One with source "MIDI CC" listens to one CC number (32-127) and
 * drives up to three parameters over a percentage range each; "links" lists the ones that point somewhere.
 */
export function controllers(t: Tree): Controller[] {
  const out: Controller[] = [];
  for (const n of t.nodes.values()) {
    if (!/\\ctl\d+$/.test(n.path) || !t.get(`${n.path}\\src`) || !t.get(`${n.path}\\opt1_address`)) continue;
    const links: ControllerLinkRow[] = [];
    for (let slot = 1; slot <= 3; slot++) {
      const target = t.get(`${n.path}\\lnk${slot}\\lnk`)?.value;
      if (typeof target !== "string" || !t.get(target)) continue; // empty, or leftover bytes the pedal reports for an unused link
      links.push({ slot, path: target, target: midiTargetName(t, target), min: num(t, `${n.path}\\lnk${slot}\\min`, 0), max: num(t, `${n.path}\\lnk${slot}\\max`, 100) });
    }
    const global = n.path.startsWith("root\\settings\\");
    out.push({
      path: n.path,
      label: global ? n.desc : tr("prefs.target.presetController", { name: n.desc.toLowerCase() }),
      source: (t.get(`${n.path}\\src`)?.meta.options as string[] | undefined)?.find((o) => o === t.get(`${n.path}\\src`)?.value) ?? "",
      // The address is a float on the pedal (one capture read 39.600002 for a CC shown as 40): it is a whole number once rounded.
      cc: (() => { const v = Math.round(Number(t.get(`${n.path}\\opt1_address`)?.value)); return v >= 32 && v <= 127 ? v : null; })(),
      links,
    });
  }
  return out.sort((a, b) => Number(b.path.startsWith("root\\settings")) - Number(a.path.startsWith("root\\settings")) || a.path.localeCompare(b.path));
}

/** What a controller link can drive: a float, or an ON/OFF switch (the pedal itself links a gate's on_off). */
export const isLinkable = (n: Node) => n.type === "float" || (n.type === "enum" && Array.isArray(n.meta.options) && n.meta.options.includes("ON") && n.meta.options.includes("OFF"));

export interface ParamTarget { path: string; label: string; group: string }

/** Targets under their headings, in list order, for a select's option groups. */
export function groupTargets<T extends { group: string }>(targets: T[]): { group: string; items: T[] }[] {
  const by = new Map<string, T[]>();
  for (const x of targets) { const g = by.get(x.group); if (g) g.push(x); else by.set(x.group, [x]); }
  return [...by].map(([group, items]) => ({ group, items }));
}

/** Every parameter a controller link can drive: editable floats and ON/OFF switches under `root\\app` (not the controllers
 *  themselves). Global, Global EQ and Preset come first, then the blocks by name; in each the block's own switch leads
 *  and the rest keep the pedal's order (so EQ bands run low to high). */
export function linkTargets(t: Tree): ParamTarget[] {
  const out: (ParamTarget & { rank: number; lead: number })[] = [];
  for (const n of t.nodes.values()) {
    if (!isLinkable(n) || !n.path.startsWith(APP) || n.path.includes("\\_") || /\\ctl\d+\\/.test(n.path) || !isEditable(n)) continue;
    const rank = n.path.startsWith(`${GLOBAL_EQ}\\`) ? 1 : n.path.startsWith(`${OUTPUT}\\pst\\`) ? 2 : n.path.startsWith(`${OUTPUT}\\`) ? 0 : 3;
    const lead = /^[^\\]+\\on_off$/.test(n.path.slice(APP.length)) || n.path === `${GLOBAL_EQ}\\on_off` ? 0 : 1;
    out.push({ path: n.path, label: midiTargetName(t, n.path), group: midiTargetGroup(t, n.path), rank, lead });
  }
  return out.sort((a, b) => a.rank - b.rank || a.group.localeCompare(b.group) || a.lead - b.lead)
    .map(({ path, label, group }) => ({ path, label, group }));
}

const TUNER_ON = "root\\settings\\tuner\\on_off";

/** What the live MIDI bridge can drive: everything `linkTargets` offers plus the global tuner switch (only when this pedal has it). */
export function bridgeTargets(t: Tree): ParamTarget[] {
  const out = linkTargets(t);
  const tuner = t.get(TUNER_ON);
  if (tuner && isLinkable(tuner)) out.unshift({ path: TUNER_ON, label: tr("prefs.target.tunerGlobal"), group: midiTargetGroup(t, TUNER_ON) });
  return out;
}

/** The controller, if any, already answering to this CC (source MIDI CC). */
export function controllerForCc(t: Tree, cc: number): Controller | undefined {
  return controllers(t).find((c) => c.source === "MIDI CC" && c.cc === cc && c.links.length);
}
