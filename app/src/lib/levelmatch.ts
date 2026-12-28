// Preset level matching: the arithmetic. Pure functions over meter readings (peak dB per channel); the run itself is
// in levelmatch.svelte.ts. It compares peak readings, not loudness as heard: a bright or compressed sound can still
// seem louder at the same figure.
import type { Meters } from "./api";

export const PRESET_LEVEL = "root\\app\\output\\pst\\level";
/** Quieter than this at the output counts as not playing. */
export const PLAYING_DB = -50;
/** How long to listen to each preset, counting only the time it is sounding. */
export const LISTEN_MS = 5000;
/** A smaller correction than this is not worth a write (dB). */
export const MIN_CHANGE = 0.5;
/** How far the playing may differ from the other takes before the row is flagged (dB). */
export const INPUT_SPREAD = 3;

/** One preset's measurement. */
export interface Take {
  name: string;
  /** The preset's own Level when it was measured (dB). */
  level: number;
  /** Average output while playing, and the highest reading (dB). */
  out: number;
  peak: number;
  /** Average input, or null when the pedal reports none. */
  input: number | null;
}
export interface Suggestion extends Take {
  /** The Level that would bring it to the target, and how far that is from now. */
  next: number;
  change: number;
  /** The Level's range stops short of the target. */
  limited: boolean;
  /** The highest reading would reach the top of the meter. */
  hot: boolean;
  /** Played clearly harder or softer than the other takes, so the comparison is doubtful. */
  uneven: boolean;
}

/** The louder channel of a pair, or null when neither is reported. */
export const louder = (pair: (number | null)[]): number | null => {
  const v = pair.filter((x): x is number => x !== null && Number.isFinite(x));
  return v.length ? Math.max(...v) : null;
};
export const isPlaying = (m: Meters) => (louder(m.outputs) ?? -Infinity) > PLAYING_DB;

/** The average of dB readings by power, so loud moments count for more than the gaps between notes. */
export const averageDb = (db: number[]): number => 10 * Math.log10(db.reduce((s, x) => s + 10 ** (x / 10), 0) / db.length);

export function median(v: number[]): number {
  const s = [...v].sort((a, b) => a - b), mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Turn the readings taken while playing into a take. */
export function takeOf(name: string, level: number, readings: Meters[]): Take {
  const outs = readings.map((r) => louder(r.outputs)).filter((x): x is number => x !== null);
  const ins = readings.map((r) => louder(r.inputs)).filter((x): x is number => x !== null);
  return { name, level, out: averageDb(outs), peak: Math.max(...outs), input: ins.length ? averageDb(ins) : null };
}

/** The Level each preset needs to match `reference` (a preset's name), or the middle of them all when it is empty. */
export function suggest(takes: Take[], reference: string, range: { min: number; max: number }): Suggestion[] {
  if (!takes.length) return [];
  const target = takes.find((x) => x.name === reference)?.out ?? median(takes.map((x) => x.out));
  const inputs = takes.map((x) => x.input).filter((x): x is number => x !== null);
  const usual = inputs.length ? median(inputs) : null;
  return takes.map((x) => {
    const wanted = x.level + target - x.out;
    let next = Math.round(Math.min(range.max, Math.max(range.min, wanted)) * 10) / 10;
    if (Math.abs(next - x.level) < MIN_CHANGE) next = x.level;
    const change = next - x.level;
    return {
      ...x, next, change,
      limited: wanted < range.min - MIN_CHANGE || wanted > range.max + MIN_CHANGE,
      hot: x.peak + change > -1,
      uneven: x.input !== null && usual !== null && Math.abs(x.input - usual) > INPUT_SPREAD,
    };
  });
}
