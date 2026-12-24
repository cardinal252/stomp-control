// One-finger swipes: what counts as one, and what is left alone (slow drags, two fingers, controls that own the movement).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EDGE_PX, fromLeftEdge, swipe } from "./swipe";
import { touch } from "../touch.testkit";

let box: HTMLElement;
let onswipe: ReturnType<typeof vi.fn<(d: string, from: { x: number; y: number }) => void>>;
let action: ReturnType<typeof swipe>;
beforeEach(() => {
  box = document.createElement("div");
  box.innerHTML = '<p>text</p><input /><div role="slider"></div>';
  document.body.append(box);
  onswipe = vi.fn();
  action = swipe(box, { onswipe });
});
afterEach(() => { action.destroy(); box.remove(); vi.useRealTimers(); document.documentElement.style.removeProperty("--safe-left"); });

describe("swipe", () => {
  for (const [name, to] of [["right", [160, 105]], ["left", [40, 95]], ["down", [105, 160]], ["up", [95, 40]]] as const) {
    it(`reports a swipe ${name} once, with where it started`, () => {
      touch(box, "touchstart", [100, 100]);
      touch(box, "touchmove", [...to]);
      touch(box, "touchmove", [to[0] * 2, to[1] * 2]);
      expect(onswipe.mock.calls.map(([d, f]) => [d, f.x, f.y])).toEqual([[name, 100, 100]]);
    });
  }
  it("ignores a short or a slanted movement", () => {
    touch(box, "touchstart", [100, 100]);
    touch(box, "touchmove", [120, 100]);
    touch(box, "touchmove", [150, 145]);
    expect(onswipe).not.toHaveBeenCalled();
  });
  it("ignores a slow drag, a second finger and a movement after the finger lifted", () => {
    vi.useFakeTimers();
    touch(box, "touchstart", [100, 100]);
    vi.advanceTimersByTime(700);
    touch(box, "touchmove", [200, 100]);
    touch(box, "touchstart", [100, 100], [200, 200]);
    touch(box, "touchmove", [200, 100], [300, 200]);
    touch(box, "touchstart", [100, 100]);
    touch(box, "touchmove", [200, 100], [300, 200]);
    for (const over of ["touchend", "touchcancel"]) {
      touch(box, "touchstart", [100, 100]);
      touch(box, over);
      touch(box, "touchmove", [200, 100]);
    }
    expect(onswipe).not.toHaveBeenCalled();
  });
  it("leaves sliders and typing boxes their own movement", () => {
    for (const own of ["input", '[role="slider"]']) {
      touch(box.querySelector(own)!, "touchstart", [100, 100]);
      touch(box, "touchmove", [200, 100]);
    }
    expect(onswipe).not.toHaveBeenCalled();
  });
  it("uses the newest handler, and none once destroyed", () => {
    const next = vi.fn();
    action.update({ onswipe: next });
    touch(box, "touchstart", [100, 100]);
    touch(box, "touchmove", [200, 100]);
    expect([onswipe.mock.calls.length, next.mock.calls.length]).toEqual([0, 1]);
    action.destroy();
    touch(box, "touchstart", [100, 100]);
    touch(box, "touchmove", [200, 100]);
    expect(next).toHaveBeenCalledTimes(1);
  });
  it("the left edge starts past the Dynamic Island", () => {
    expect([fromLeftEdge(EDGE_PX), fromLeftEdge(EDGE_PX + 1)]).toEqual([true, false]);
    document.documentElement.style.setProperty("--safe-left", "59px");
    expect([fromLeftEdge(EDGE_PX + 59), fromLeftEdge(EDGE_PX + 60)]).toEqual([true, false]);
  });
});
