// Faceplate style (Settings > Theme > Control style): which blocks get a drawn amp or pedal, and which
// parameters sit on it. Everything else about a block (menus, the extra parameters) stays in the normal
// panel below, drawn as dials. Design: design/AmpFace.dc.html, design/EffectFace.dc.html.
import type { Tree } from "./model";
import type { Category } from "./blocks";
import { blockCategory } from "./blocks";

export type AmpFamily = "british" | "cali" | "american";

export interface FaceKnob {
  /** Full node path. */
  path: string;
  /** Short legend printed on the faceplate (cosmetic); the accessible name is the node's own name. */
  legend: string;
  /** Labels printed round the knob at given node values (e.g. intervals in semitones). */
  marks?: { value: number; text: string }[];
  /** Small labels printed at the two ends of the knob's travel (left, right), e.g. FLAT and CUT. */
  ends?: [string, string];
}
export interface Face {
  kind: "amp" | "pedal" | "wah" | "geq" | "verb" | "chorus" | "phaser" | "delay" | "pitch" | "drive" | "flanger" | "studio" | "dyna" | "gate" | "detune" | "bend" | "pickup" | "match";
  family?: AmpFamily;
  cat: Category;
  /** Printed on the enclosure. */
  title: string;
  /** Small caption in the corner of a pedal. */
  tag: string;
  knobs: FaceKnob[];
  /** Graphic EQ: the output level knob's node. */
  level?: string;
  /** Wah and Classic Pitch: the treadle's node. */
  treadle?: string;
  /** Classic Pitch: the treadle bends the pitch only in Flex mode; otherwise it is drawn dimmed. */
  flex?: boolean;
  /** VxAmp: the tone match loaded in the block, named on the screen (its menu stays below the plate). */
  model?: string;
  /** Pickup Sim: the output pickup, on the big dial and in the display. */
  output?: string;
  /** Reverb and delay: the enum drawn as a rotary (reverb Mode, delay Subdivision).
   *  Reverb, delay and chorus: `small` is how many of the knobs (from the start) make the top row. */
  mode?: string;
  small?: number;
  /** Delay: the node shown in the display window (the time). */
  display?: string;
  /** One big semitone knob (Virtual Capo). */
  big?: boolean;
  /** Amp only: the Dual Amp (`nam2`) drawn as its own plate under this one; absent when the pedal has none. */
  second?: Face;
  /** Amp only: the Dual Amp's enable, model and the two pan nodes, which the panel draws between the plates. */
  dual?: { power: string; model?: string; pans: string[] };
}

/** Which amp the model name looks like; any other named model gets the generic one, null only when there is no model. */
export function ampFamily(model: unknown): AmpFamily | null {
  const m = String(model ?? "").replace(/^(CR|HP42) - /, "").toLowerCase();
  if (/brit|plexi|marshall|900/.test(m)) return "british";
  if (/american|pivi|clean|blues|twin|deluxe/.test(m)) return "american";
  if (/cali|mt zone|ed van|senz|compound|lead|crunch/.test(m)) return "cali";
  return m ? "cali" : null; // a model we do not know by name (a captured NAM amp, say) still gets a faceplate
}

type K = [rel: string, legend?: string];
const AMP: K[] = [["gain", "GAIN"], ["low", "BASS"], ["mid", "MIDDLE"], ["treble", "TREBLE"], ["lvl", "VOLUME"]];
const PEDAL: Record<string, K[]> = {
  mod: [["rate\\rawdata", "RATE"], ["dpth", "DEPTH"], ["mix", "DRY-WET"], ["lvl", "LEVEL"]],
  mod_pre: [["rate\\rawdata", "RATE"], ["dpth", "DEPTH"], ["mix", "DRY-WET"], ["lvl", "LEVEL"]],
  dtchr: [["dtnl"], ["dtnr"], ["mix"], ["lvl", "LEVEL"]],
  rotary: [["ratio", "RATIO"], ["stereo"], ["mix"], ["level"]],
  vfold: [["vol", "VOLUME"], ["boost"]],
};
const TAG: Partial<Record<Category, string>> = { gate: "GATE", comp: "COMP", mod: "MOD", drive: "DRIVE", eq: "EQ", delay: "DELAY", reverb: "REVERB", expr: "PEDAL", pitch: "PITCH" };

const last = (p: string) => p.slice(p.lastIndexOf("\\") + 1);

/** The faceplate for the block shown in the editor (`shown` is the effective path, `title` its display name), or null. */
export function faceFor(tree: Tree, shown: string, title: string): Face | null {
  const key = last(shown);
  const pick = (list: K[]): FaceKnob[] =>
    list.flatMap(([rel, legend]) => {
      const n = tree.get(`${shown}\\${rel}`);
      return n && n.type === "float" ? [{ path: n.path, legend: legend ?? n.desc.toUpperCase() }] : [];
    });
  const cat = blockCategory(shown.endsWith("wfolder") || shown.endsWith("vfold") ? "root\\app\\exp" : shown);
  if (key === "amp") {
    const family = ampFamily(tree.get(`${shown}\\model`)?.value);
    const knobs = pick(AMP);
    if (!family || !knobs.length) return null;
    const face: Face = { kind: "amp", family, cat, title, tag: "AMP", knobs };
    const two = tree.get(`${shown}\\nam2`) ? faceFor(tree, `${shown}\\nam2`, "Dual Amp") : null;
    if (two) {
      face.second = two;
      const pans = ["pan1", "pan2"].flatMap((r) => tree.get(`${shown}\\nam2\\${r}`) ? [`${shown}\\nam2\\${r}`] : []);
      face.dual = { power: `${shown}\\nam2`, model: tree.get(`${shown}\\nam2\\model`)?.path, pans };
    }
    return face;
  }
  if (key === "vxamp") {
    // VxAmp plays a tone match, not an amp we could name a family for: its own head, with the match's name on a screen.
    // Drawn with no match loaded too, as the knobs still work. Gain is a trim around 0 dB, so its middle is marked.
    const knobs = pick([["gain", "GAIN"], ["bass", "BASS"], ["mid", "MIDDLE"], ["treble", "TREBLE"], ["sag", "SAG"], ["lvl", "VOLUME"]])
      .map((k) => (k.legend === "GAIN" ? { ...k, marks: [{ value: 0, text: "0" }] } : k));
    return knobs.length ? { kind: "match", cat, title, tag: "TONE MATCH", knobs, model: tree.get(`${shown}\\model`)?.path } : null;
  }
  if (key === "nam2") {
    // The second amp of the Dual Amp: same five controls, but the model is its own, so its own family.
    // No model chosen yet (a fresh Dual Amp): draw the British one rather than nothing.
    const family = ampFamily(tree.get(`${shown}\\model`)?.value) ?? "british";
    const knobs = pick(AMP);
    return knobs.length ? { kind: "amp", family, cat: blockCategory(shown.slice(0, shown.lastIndexOf("\\"))), title, tag: "AMP 2", knobs } : null;
  }
  if (key === "wfolder") {
    const pos = tree.get(`${shown}\\pos`);
    const knobs = pick([["int", "EMPHASIS"], ["lo_sw", "LO"], ["hi_sw", "HI"]]);
    return pos?.type === "float" ? { kind: "wah", cat, title, tag: TAG.expr!, knobs, treadle: pos.path } : null;
  }
  if (key === "eq" || key === "eq2") {
    // Graphic EQ: one fader per band (each band's description is its frequency) and the output level.
    const bands = pick(Array.from({ length: 12 }, (_, i): K => [`eq_nbands\\band_${i}`]));
    const level = tree.get(`${shown}\\eq_nbands\\level`);
    return bands.length ? { kind: "geq", cat, title, tag: TAG.eq!, knobs: bands, level: level?.type === "float" ? level.path : undefined } : null;
  }
  if (key === "pitch") {
    if (tree.get(`${shown}\\v2folder\\on_off`)?.value === "ON") {
      // Dual Detune: a twin-voice detuner, one row of Detune, Pan and Mix per voice.
      const one = pick([["detune", "DETUNE"], ["pan", "PAN"], ["lvl1", "WET MIX"]]);
      const two = pick([["v2folder\\detune", "DETUNE"], ["v2folder\\pan", "PAN"], ["v2folder\\lvl", "WET MIX"]]);
      return one.length && two.length ? { kind: "detune", cat, title, tag: TAG.pitch!, knobs: [...one, ...two], small: one.length } : null;
    }
    // Pitch-shifter layout: Blend (the wet mix) and Shift (the pitch, intervals printed round it), the Engine as a two-way toggle.
    const marks = [[-24, "-2 OCT"], [-12, "-OCT"], [-7, "-5th"], [0, "0"], [7, "5th"], [12, "OCT"], [24, "2 OCT"]].map(([value, text]) => ({ value: value as number, text: text as string }));
    const knobs = pick([["lvl1", "BLEND"], ["pitch", "SHIFT"]]).map((k) => (k.legend === "SHIFT" ? { ...k, marks } : k));
    // The toggle: the Engine (CAPO / SYNTH) where the firmware has it, else the Mode (Transpose / Expression).
    const two = [`${shown}\\engine`, `${shown}\\mode`].map((p) => tree.get(p)).find((n) => n?.type === "enum" && Array.isArray(n.meta.options) && n.meta.options.length === 2);
    return knobs.some((k) => k.legend === "SHIFT") ? { kind: "pitch", cat, title, tag: TAG.pitch!, knobs, mode: two?.path } : null;
  }
  if (key === "pitch_time") {
    // Classic Pitch: a treadle pitch bender. Transpose mode has the Transpose knob; Flex has the treadle's Heel and Toe.
    // Whichever pair is not drawn, and the Mode itself, stay below as normal controls.
    const flex = tree.get(`${shown}\\mode`)?.value === "Flex";
    const knobs = pick([...(flex ? [["fheel", "HEEL"], ["ftoe", "TOE"]] as K[] : [["tPitch", "TRANSPOSE"]] as K[]), ["dtn", "DETUNE"], ["dmix", "DRY"], ["wmix", "WET"]]);
    const alg = tree.get(`${shown}\\alg`);
    const pedal = tree.get(`${shown}\\fctrl`);
    return knobs.length ? { kind: "bend", cat, title, tag: TAG.pitch!, knobs, flex,
      mode: alg?.type === "enum" ? alg.path : undefined, treadle: pedal?.type === "float" ? pedal.path : undefined } : null;
  }
  if (key === "pickup") {
    // Pickup Sim: the input pickup on a slide switch, the output pickup on a big dial and in the display.
    const input = tree.get(`${shown}\\in_pick`);
    const output = tree.get(`${shown}\\out_pick`);
    if (output?.type !== "enum") return null;
    return { kind: "pickup", cat, title, tag: "PICKUP", knobs: pick([["mix", "DRY-WET"], ["pan", "PAN"]]), mode: input?.type === "enum" ? input.path : undefined, output: output.path };
  }
  if (key === "gate") {
    // Compact noise-suppressor layout: Threshold and Decay (the release), MIN / MAX under each, the Source as a two-way rotary.
    const mm: [string, string] = ["MIN", "MAX"];
    const knobs = pick([["threshold", "THRESHOLD"], ["release", "DECAY"]]).map((k) => ({ ...k, ends: mm }));
    const src = tree.get(`${shown}\\source`);
    return knobs.length ? { kind: "gate", cat, title, tag: TAG.gate!, knobs, mode: src?.type === "enum" ? src.path : undefined } : null;
  }
  if (key === "comp" && tree.get(`${shown}\\md`)?.value === "Studio") {
    // Studio (FET-style) compressor: Knee, Out (Makeup), Thresh across the top, Ratio, Attack, Release below.
    const top = pick([["knee", "KNEE"], ["makeup", "OUT"], ["threshold", "THRESH"]]);
    const low = pick([["ratio", "RATIO"], ["attack", "ATTACK"], ["release", "RELEASE"]]);
    return top.length + low.length ? { kind: "studio", cat, title, tag: TAG.comp!, knobs: [...top, ...low], small: top.length } : null;
  }
  if (key === "comp" || key === "dyna_comp") {
    // Two-knob compressor: Output and Sensitivity (the Compressor's Makeup in Dyn mode; Dynamic Comp's own Output).
    const knobs = pick([[key === "comp" ? "makeup" : "output", "OUTPUT"], ["sensitivity", "SENSITIVITY"]]);
    return knobs.length ? { kind: "dyna", cat, title, tag: TAG.comp!, knobs } : null;
  }
  if (key === "drive") {
    // Boutique-overdrive layout: Bass, Mids, Treble across the top (whichever the firmware has), Level and Gain below.
    const top = pick([["low", "BASS"], ["mid", "MIDS"], ["treble", "TREBLE"]]);
    const low = pick([["lvl", "LEVEL"], ["gain", "GAIN"]]);
    return top.length + low.length ? { kind: "drive", cat, title, tag: TAG.drive!, knobs: [...top, ...low], small: top.length } : null;
  }
  if (key === "reverb" || key === "reverb2") {
    // Studio-reverb layout (shared with the delay): the type on the display and on a rotary with LEDs, a top row of
    // Level, Decay, Pre-Delay, Mix and a bottom row of Tone, Hi Cut, Spread and Mod.
    const top = pick([["lvl", "LEVEL"], ["decay", "DECAY"], ["pre_dly", "PRE-DELAY"], ["mix", "MIX"]]);
    const low = pick([["tcfolder\\tone", "TONE"], ["tcfolder\\hi_cut", "HI CUT"], ["tcfolder\\spread", "SPREAD"], ["mod", "MOD"]]);
    const mode = tree.get(`${shown}\\mode`);
    if (!top.length) return null;
    return { kind: "verb", cat, title, tag: TAG.reverb!, knobs: [...top, ...low], small: top.length, mode: mode?.type === "enum" ? mode.path : undefined };
  }
  if (key === "delay" || key === "delay2") {
    // Studio-delay layout: a display window (the time), the subdivision as a rotary with LEDs, a top row of
    // Level, Time, Repeats, Mix and a bottom row of Filter (Hi-Cut), Tape, and the modulation's Speed and Depth.
    const top = pick([["lvl", "LEVEL"], ["dlytime\\rawdata", "TIME"], ["fdbk", "REPEATS"], ["mix", "MIX"]]);
    const low = pick([["tcfolder\\hi_damp", "FILTER"], ["tcfolder\\tape", "TAPE"], ["modfolder\\rate\\rawdata", "SPEED"], ["modfolder\\dpth", "DEPTH"]]);
    const time = tree.get(`${shown}\\dlytime\\rawdata`);
    const sbdv = tree.get(`${shown}\\dlytime\\sbdv`);
    return top.length ? { kind: "delay", cat, title, tag: TAG.delay!, knobs: [...top, ...low], small: top.length,
      display: time?.type === "float" ? time.path : undefined, mode: sbdv?.type === "enum" ? sbdv.path : undefined } : null;
  }
  const flangerMode = (key === "mod" || key === "mod_pre") && tree.get(`${shown}\\mode`)?.value === "Flanger";
  if (key === "flanger" || flangerMode) {
    // Three-knob flanger: Vintage Flanger's Rate, Manual, Depth (Resonance stays a dial); a Mod Engine's Rate, Depth, Mix.
    const knobs = pick(flangerMode ? [["rate\\rawdata", "RATE"], ["dpth", "DEPTH"], ["mix", "MIX"]] : [["rate", "RATE"], ["manual", "MANUAL"], ["depth", "DEPTH"]]);
    return knobs.length ? { kind: "flanger", cat, title, tag: TAG.mod!, knobs } : null;
  }
  if ((key === "mod" || key === "mod_pre") && tree.get(`${shown}\\mode`)?.value === "Phaser") {
    // One-knob phaser: Speed (the rate) only; depth, mix, level and the rest stay as dials below.
    const knobs = pick([["rate\\rawdata", "SPEED"]]);
    return knobs.length ? { kind: "phaser", cat, title, tag: TAG.mod!, knobs } : null;
  }
  const chorusMode = (key === "mod" || key === "mod_pre") && tree.get(`${shown}\\mode`)?.value === "Chorus";
  if (key === "chorus" || chorusMode) {
    // Compact chorus layout: an optional top pair of tone cuts, then Level, Rate and Depth in a row.
    // Both cut knobs read flat at the left (Lo-Cut at its lowest, Hi-Cut reversed) and cut at the right.
    const flat: [string, string] = ["FLAT", "CUT"];
    const top = chorusMode ? pick([["tcfolder\\locut", "LOW"], ["tcfolder\\hicut", "HIGH"]]).map((k) => ({ ...k, ends: flat })) : [];
    const row = pick(chorusMode ? [["lvl", "LEVEL"], ["rate\\rawdata", "RATE"], ["dpth", "DEPTH"]] : [["effect", "LEVEL"], ["rate", "RATE"], ["depth", "DEPTH"]]);
    return row.length ? { kind: "chorus", cat, title, tag: TAG.mod!, knobs: [...top, ...row], small: top.length } : null;
  }
  const list = PEDAL[key];
  const knobs = list ? pick(list) : [];
  return knobs.length ? { kind: "pedal", cat, title, tag: TAG[cat] ?? title.toUpperCase().slice(0, 6), knobs } : null;
}

/** Every node path a faceplate draws, so the panel below does not list them twice.
 *  Not the VxAmp's `model`: the screen only names it, the menu below picks it.
 *  Not the Pickup Sim's `output`: its dial has 18 unlabelled positions, so the menu stays too, to pick one by name. */
export const facePaths = (f: Face): Set<string> =>
  new Set([
    ...f.knobs.map((k) => k.path),
    ...(f.treadle ? [f.treadle] : []),
    ...(f.level ? [f.level] : []),
    ...(f.mode ? [f.mode] : []),
    ...(f.second ? facePaths(f.second) : []),
    ...(f.dual ? [`${f.dual.power}\\on_off`, ...(f.dual.model ? [f.dual.model] : []), ...f.dual.pans] : []),
  ]);
