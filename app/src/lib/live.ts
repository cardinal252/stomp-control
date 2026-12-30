import { PRESET_COLOR } from "./policy";
import { chainSlots, footswitchCount, isEditable, presetList, type Node, type Tree } from "./model";
import { blockName, EXP_VOLUME, EXP_WAH } from "./blocks";
import { linkTargets, type ParamTarget } from "./midimap";

/**
 * F1-F4 are rotary encoders on the pedal. Measured on hardware: with nothing assigned for the preset
 * they drive the main NAM amp's Low, Mid, Treble and Gain. A long press on a key assigns another
 * parameter per preset, but WHERE that is stored in the tree is not known yet, so assignments are
 * looked for on these controller nodes (a link whose value is a parameter path) and the amp defaults
 * are used when none resolves.
 */
export const DEFAULT_KNOBS = [
  "root\\app\\amp\\low",
  "root\\app\\amp\\mid",
  "root\\app\\amp\\treble",
  "root\\app\\amp\\gain",
] as const;

/**
 * Where a default knob's parameter is looked for when the amp lacks it. The AMP Station's amp has only
 * gain; its tone controls are in its fixed `eq` folder (firmware 2.5.1). Whether its own knobs drive these
 * is not known: they are only what Live shows by default.
 */
export const FALLBACK_KNOBS = [
  "root\\app\\eq\\low",
  "root\\app\\eq\\mid",
  "root\\app\\eq\\treble",
  "root\\app\\amp\\gain",
] as const;

export const KNOB_CONTROLLERS = [
  "root\\app\\output\\pst\\ctl1",
  "root\\app\\output\\pst\\ctl2",
  "root\\app\\output\\pst\\ctl3",
  "root\\settings\\misc\\ctl3",
] as const;

export interface LiveKnob {
  n: number;
  /** The parameter the dial shows (an assignment, else the amp default); undefined if the tree lacks it. */
  node: Node | undefined;
  /** True when it came from an assignment rather than the default mapping. */
  assigned: boolean;
  /** The block it belongs to, e.g. "Amp". */
  block: string;
}

/** A controller's link (`lnk1..3`) is an assignment only if its value is the path of a float parameter. */
function resolve(tree: Tree, ctl: string): Node | undefined {
  for (const k of ["lnk1", "lnk2", "lnk3"]) {
    const v = tree.get(`${ctl}\\${k}`)?.value;
    if (typeof v !== "string" || !v) continue;
    const target = tree.get(v);
    if (target && target.type === "float") return target;
  }
  return undefined;
}

export function liveKnobs(tree: Tree): LiveKnob[] {
  return KNOB_CONTROLLERS.map((ctl, i) => {
    const hit = resolve(tree, ctl);
    const node = hit ?? tree.get(DEFAULT_KNOBS[i]) ?? tree.get(FALLBACK_KNOBS[i]);
    const parent = node ? node.path.slice(0, node.path.lastIndexOf("\\")) : "";
    return { n: i + 1, node, assigned: !!hit, block: node && tree.get(parent) ? blockName(tree, parent) : "" };
  });
}

/** The four paths the Live view re-reads while it is open (so the dials follow the physical knobs). */
export const liveParamPaths = (tree: Tree): string[] => liveKnobs(tree).flatMap((k) => (k.node ? [k.node.path] : []));

/** The on/off of every block in the chain; the expression block has one for the volume and one for the wah. */
export const liveSwitchPaths = (tree: Tree): string[] =>
  chainSlots(tree)
    .flatMap(({ path }) => (!path ? [] : EXP_WAH.startsWith(`${path}\\`) ? [EXP_VOLUME, EXP_WAH] : [path]))
    .map((p) => `${p}\\on_off`)
    .filter((p) => tree.get(p));

/** The current bank's three footswitch presets (A, B, C); `null` when the bank has no preset there. */
export function bankSwitches(tree: Tree, current: string) {
  const list = presetList(tree);
  const cur = list.find((p) => p.name === current);
  // A unit with one footswitch has no banks: no letters and no row of buttons.
  if (footswitchCount(tree) === 1) return { banked: false, bank: 0, letter: "", buttons: [] as { key: string; preset: string | null }[] };
  const bank = cur ? Math.floor(cur.index / 3) : 0;
  return {
    banked: true,
    bank,
    letter: cur ? "ABC"[cur.index % 3] : "",
    buttons: [0, 1, 2].map((k) => ({ key: "ABC"[k], preset: list.find((p) => p.index === bank * 3 + k)?.name ?? null })),
  };
}

/** The loaded preset's LED colour (`Preset Color`, `RRGGBB`). */
export { PRESET_COLOR };

/**
 * The loaded preset's LED colour as `#rrggbb`, and whether text on it should be dark (a light colour such as yellow);
 * null when the unit does not report one or reports black (the LED off), so the theme's accent is used instead.
 */
export function presetColor(tree: Tree): { bg: string; dark: boolean } | null {
  const v = tree.get(PRESET_COLOR)?.value;
  if (typeof v !== "string" || !/^[0-9a-f]{6}$/i.test(v) || /^0{6}$/.test(v)) return null;
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(v.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  // White and black text read equally well at a relative luminance of about 0.18; above it, dark text reads better.
  return { bg: `#${v.toLowerCase()}`, dark: 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.18 };
}

/** The parameters a knob can drive: the floats a MIDI controller can (same names, headings and order). */
export function assignableParams(tree: Tree): ParamTarget[] {
  return linkTargets(tree).filter((p) => tree.get(p.path)?.type === "float");
}
