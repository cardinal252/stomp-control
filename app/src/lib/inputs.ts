// The unit's input channels: the gain (and, on an AMP Station, the analog pad) of each, for the panel behind the IN tile.
// These are device settings under root\settings\input, shared by every preset. A PRO keeps them flat, an AMP Station in in1/in2.
import type { Node, Tree } from "./model";

/** What `store.selected` holds while the input panel is open. */
export const INPUT = "root\\settings\\input";

export interface InputChannel { n: number; gain?: Node; /** The gain's value in dB (0 without one). */ gainDb: number; pad?: Node; /** Cable in the jack; null when the unit does not say. */ connected: boolean | null }

export function inputChannels(tree: Tree): InputChannel[] {
  return [1, 2].map((n) => {
    const find = (name: string) => tree.get(`${INPUT}\\${name}${n}`) ?? tree.get(`${INPUT}\\in${n}\\${name}${n}`);
    const c = find("_connected");
    const gain = find("gain");
    return { n, gain, gainDb: Number(gain?.value) || 0, pad: find("pad"), connected: c ? c.value === "YES" : null };
  }).filter((c) => c.gain || c.pad);
}

/** The unit measures the input before its digital gain (write-policy.md), so the level going into the chain is worked out here. Silence stays silence. */
export const afterGain = (db: number | null, gainDb: number): number | null => (db === null || db <= -100 ? db : db + gainDb);
