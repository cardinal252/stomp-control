import { describe, expect, it } from "vitest";
import { averageDb, isPlaying, louder, median, suggest, takeOf, type Take } from "./levelmatch";

const take = (name: string, out: number, over: Partial<Take> = {}): Take => ({ name, level: 0, out, peak: out + 6, input: -20, ...over });
const range = { min: -20, max: 20 };
const by = (r: ReturnType<typeof suggest>, n: string) => r.find((x) => x.name === n)!;

describe("readings", () => {
  it("takes the louder channel and ignores missing ones", () => {
    expect(louder([null, -20])).toBe(-20);
    expect(louder([-30, -20])).toBe(-20);
    expect(louder([null, null])).toBeNull();
  });
  it("counts as playing only above the floor", () => {
    expect(isPlaying({ inputs: [], outputs: [-51, null] })).toBe(false);
    expect(isPlaying({ inputs: [], outputs: [-49, null] })).toBe(true);
    expect(isPlaying({ inputs: [], outputs: [null, null] })).toBe(false);
  });
  it("averages by power, not by decibel", () => {
    expect(averageDb([-20, -20])).toBeCloseTo(-20);
    expect(averageDb([-20, -40])).toBeCloseTo(-22.97, 1);
  });
  it("summarises a take, with no input when the pedal reports none", () => {
    const t = takeOf("A", 2, [{ inputs: [null, null], outputs: [-20, -22] }, { inputs: [null, null], outputs: [-20, -10] }]);
    expect(t).toMatchObject({ name: "A", level: 2, peak: -10, input: null });
  });
  it("finds the middle of odd and even counts", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
  });
});

describe("suggest", () => {
  it("aims for the middle, or for the chosen preset", () => {
    const takes = [take("A", -30), take("B", -24), take("C", -20)];
    expect(suggest(takes, "", range).map((s) => s.change)).toEqual([6, 0, -4]);
    expect(suggest(takes, "C", range).map((s) => s.change)).toEqual([10, 4, 0]);
    expect(suggest(takes, "gone", range).map((s) => s.change)).toEqual([6, 0, -4]);
    expect(suggest([], "", range)).toEqual([]);
  });
  it("adds to the Level the preset already has, and leaves tiny differences alone", () => {
    const r = suggest([take("A", -24, { level: -3 }), take("B", -20), take("C", -20.3, { level: 1.23 })], "B", range);
    expect(by(r, "A")).toMatchObject({ next: 1, change: 4 });
    expect(by(r, "C")).toMatchObject({ next: 1.23, change: 0 });
  });
  it("stops at the end of the control and says so", () => {
    expect(by(suggest([take("A", -45), take("B", -20)], "B", range), "A")).toMatchObject({ next: 20, limited: true });
  });
  it("flags a preset that would clip and one that was played differently", () => {
    const r = suggest([take("A", -10, { peak: -4 }), take("B", -5, { peak: -4 }), take("C", -5, { input: -12 })], "B", range);
    expect(by(r, "A").hot).toBe(true);
    expect(by(r, "C").uneven).toBe(true);
    expect(by(r, "B")).toMatchObject({ hot: false, uneven: false, limited: false });
  });
});
