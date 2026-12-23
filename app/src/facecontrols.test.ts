// The drawn controls on a faceplate, rendered directly: pointer drags, keys, display-only mode and the dial markings.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import fx from "../public/tree.json";
import FaceKnob from "./components/FaceKnob.svelte";
import FaceFader from "./components/FaceFader.svelte";
import { store } from "./lib/store.svelte";

const GAIN = "root\\app\\amp\\gain";
const node = () => store.tree!.get(GAIN)!;
const val = () => Number(node().value);

beforeEach(async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(fx))));
  await store.connect("sim");
  store.editing = true;
});
afterEach(async () => { cleanup(); await store.disconnect(); vi.unstubAllGlobals(); });

const pos = () => Number(screen.getByRole("slider").getAttribute("aria-valuenow"));

describe("FaceKnob", () => {
  it("drags up to turn up and down to turn down, clamped to the ends, and stops on release", async () => {
    render(FaceKnob, { node: node(), legend: "GAIN", look: "gold", nums: "all" });
    const k = screen.getByTestId("face-knob");
    await fireEvent.keyDown(k, { key: "Home" });
    await waitFor(() => expect(pos()).toBe(0));
    await fireEvent.pointerDown(k, { clientY: 200, pointerId: 1 });
    await fireEvent.pointerMove(k, { clientY: 120, pointerId: 1 }); // 80px up of 160
    await waitFor(() => expect(pos()).toBeCloseTo(0.5, 1));
    await fireEvent.pointerMove(k, { clientY: -500, pointerId: 1 });
    await waitFor(() => expect(pos()).toBe(1));
    await fireEvent.pointerMove(k, { clientY: 900, pointerId: 1 });
    await waitFor(() => expect(pos()).toBe(0));
    await fireEvent.pointerUp(k, { pointerId: 1 });
    await fireEvent.pointerMove(k, { clientY: 0, pointerId: 1 });
    await tickAll();
    expect(pos()).toBe(0); // no longer dragging
    await fireEvent.pointerDown(k, { clientY: 100, pointerId: 2 });
    await fireEvent.pointerCancel(k, { pointerId: 2 });
    await fireEvent.pointerMove(k, { clientY: 0, pointerId: 2 });
    await tickAll();
    expect(pos()).toBe(0);
  });

  it("steps with the arrow keys (shift for a big step), page keys and End; other keys do nothing", async () => {
    render(FaceKnob, { node: node(), legend: "GAIN", look: "gloss", nums: "ends" });
    const k = screen.getByTestId("face-knob");
    await fireEvent.keyDown(k, { key: "Home" });
    await waitFor(() => expect(pos()).toBe(0));
    await fireEvent.keyDown(k, { key: "ArrowRight" });
    await waitFor(() => expect(pos()).toBeCloseTo(0.01, 2));
    await fireEvent.keyDown(k, { key: "ArrowUp", shiftKey: true });
    await waitFor(() => expect(pos()).toBeCloseTo(0.11, 2));
    await fireEvent.keyDown(k, { key: "PageUp" });
    await waitFor(() => expect(pos()).toBeCloseTo(0.21, 2));
    await fireEvent.keyDown(k, { key: "PageDown" });
    await fireEvent.keyDown(k, { key: "ArrowLeft" });
    await fireEvent.keyDown(k, { key: "ArrowDown", shiftKey: true });
    await waitFor(() => expect(pos()).toBeCloseTo(0, 1));
    const before = val();
    const e = new KeyboardEvent("keydown", { key: "x", cancelable: true, bubbles: true });
    k.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
    expect(val()).toBe(before);
    await fireEvent.keyDown(k, { key: "End" });
    await waitFor(() => expect(pos()).toBe(1));
  });

  it("is display only while editing is off: no focus stop, and no key or drag changes it", async () => {
    store.editing = false;
    render(FaceKnob, { node: node(), legend: "GAIN", look: "dome", nums: "ten" });
    const k = screen.getByTestId("face-knob");
    expect(k.getAttribute("aria-disabled")).toBe("true");
    expect(k.getAttribute("tabindex")).toBe("-1");
    const before = val();
    await fireEvent.keyDown(k, { key: "End" });
    await fireEvent.pointerDown(k, { clientY: 100, pointerId: 1 });
    await fireEvent.pointerMove(k, { clientY: 0, pointerId: 1 });
    await tickAll();
    expect(val()).toBe(before);
    expect(screen.getAllByText(/^(10|1)$/).length).toBeGreaterThan(0); // the 1..10 markings
  });

  it("draws 0..10 numbers for 'all', 0/5/10 for 'ends' and none for 'none'", () => {
    const { unmount } = render(FaceKnob, { node: node(), legend: "GAIN", look: "pedal", nums: "all" });
    expect(document.querySelectorAll(".num")).toHaveLength(11);
    unmount();
    const b = render(FaceKnob, { node: node(), legend: "GAIN", look: "pedal", nums: "ends" });
    expect(Array.from(document.querySelectorAll(".num")).map((n) => n.textContent)).toEqual(["0", "5", "10"]);
    b.unmount();
    render(FaceKnob, { node: node(), legend: "GAIN", look: "pedal" });
    expect(document.querySelectorAll(".num")).toHaveLength(0);
  });

  it("as a treadle it drags more slowly, prints its name only and has no separate legend or value", async () => {
    render(FaceKnob, { node: node(), legend: "POSITION", look: "treadle" });
    const t = screen.getByTestId("face-treadle");
    expect(document.querySelector(".legend")).toBeNull();
    expect(document.querySelector(".val")).toBeNull();
    expect(t.querySelector(".pos")!.textContent).toBe("POSITION");
    await fireEvent.keyDown(t, { key: "Home" });
    await waitFor(() => expect(pos()).toBe(0));
    await fireEvent.pointerDown(t, { clientY: 300, pointerId: 1 });
    await fireEvent.pointerMove(t, { clientY: 240, pointerId: 1 }); // 60px of 120
    await waitFor(() => expect(pos()).toBeCloseTo(0.5, 1));
    await fireEvent.pointerUp(t, { pointerId: 1 });
  });
});

describe("FaceFader", () => {
  const rect = (el: Element, height: number) => { el.getBoundingClientRect = () => ({ top: 10, height, bottom: 10 + height, left: 0, right: 38, width: 38, x: 0, y: 10, toJSON() {} }); };

  it("follows the pointer down the slot, ignores a slot with no height, and releases", async () => {
    render(FaceFader, { node: node(), legend: "100" });
    const f = screen.getByTestId("face-fader");
    await fireEvent.keyDown(f, { key: "Home" });
    await waitFor(() => expect(pos()).toBe(0));
    rect(f, 0);
    await fireEvent.pointerDown(f, { clientY: 30, pointerId: 1 });
    await tickAll();
    expect(pos()).toBe(0); // nothing to measure against
    await fireEvent.pointerUp(f, { pointerId: 1 });
    rect(f, 100);
    await fireEvent.pointerDown(f, { clientY: 35, pointerId: 1 });
    await fireEvent.pointerUp(f, { clientY: 35, pointerId: 1 });
    await waitFor(() => expect(pos()).toBeCloseTo(0.75, 1));
    await fireEvent.pointerDown(f, { clientY: 35, pointerId: 1 });
    await fireEvent.pointerMove(f, { clientY: -100, pointerId: 1 });
    await waitFor(() => expect(pos()).toBe(1));
    await fireEvent.pointerCancel(f, { pointerId: 1 });
    await fireEvent.pointerMove(f, { clientY: 110, pointerId: 1 });
    await tickAll();
    expect(pos()).toBe(1);
  });

  it("moves with the arrows (shift is a big step), page keys and the ends; other keys do nothing", async () => {
    render(FaceFader, { node: node(), legend: "100" });
    const f = screen.getByTestId("face-fader");
    await fireEvent.keyDown(f, { key: "Home" });
    await waitFor(() => expect(pos()).toBe(0));
    await fireEvent.keyDown(f, { key: "ArrowUp" });
    await waitFor(() => expect(pos()).toBeCloseTo(0.02, 2));
    await fireEvent.keyDown(f, { key: "ArrowRight", shiftKey: true });
    await waitFor(() => expect(pos()).toBeCloseTo(0.12, 2));
    await fireEvent.keyDown(f, { key: "PageUp" });
    await waitFor(() => expect(pos()).toBeCloseTo(0.22, 2));
    await fireEvent.keyDown(f, { key: "PageDown" });
    await fireEvent.keyDown(f, { key: "ArrowDown" });
    await fireEvent.keyDown(f, { key: "ArrowLeft", shiftKey: true });
    await waitFor(() => expect(pos()).toBeCloseTo(0.0, 1));
    const e = new KeyboardEvent("keydown", { key: "q", cancelable: true, bubbles: true });
    f.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
    await fireEvent.keyDown(f, { key: "End" });
    await waitFor(() => expect(pos()).toBe(1));
  });

  it("is display only while editing is off, and shows the value without its dB", async () => {
    store.editing = false;
    render(FaceFader, { node: node(), legend: "100" });
    const f = screen.getByTestId("face-fader");
    expect(f.getAttribute("aria-disabled")).toBe("true");
    expect(f.getAttribute("tabindex")).toBe("-1");
    const before = val();
    rect(f, 100);
    await fireEvent.keyDown(f, { key: "End" });
    await fireEvent.pointerDown(f, { clientY: 10, pointerId: 1 });
    await tickAll();
    expect(val()).toBe(before);
    expect(document.querySelector(".val")).toBeNull();
  });

  it("shows no value until double-clicked or right-clicked; while editing that opens the box, without the dB", async () => {
    render(FaceFader, { node: node(), legend: "100" });
    const f = screen.getByTestId("face-fader");
    expect(document.querySelector(".val")).toBeNull();
    await fireEvent.contextMenu(f);
    const input = (await screen.findByTestId("face-fader-value-input")) as HTMLInputElement;
    expect(input.value).not.toMatch(/dB/);
    await fireEvent.keyDown(input, { key: "Escape" });
    await waitFor(() => expect(document.querySelector(".val")).toBeNull());
  });
});

describe("faceplate values on demand", () => {
  it("a knob prints no value; right-click while editing opens the typing box, Enter sets the value and closes it", async () => {
    render(FaceKnob, { node: node(), legend: "GAIN", look: "pedal" });
    const k = screen.getByTestId("face-knob");
    expect(document.querySelector(".val")).toBeNull();
    expect(k.getAttribute("title")).toBeTruthy();
    await fireEvent.contextMenu(k);
    const input = (await screen.findByTestId("face-knob-value-input")) as HTMLInputElement;
    await fireEvent.input(input, { target: { value: "3" } });
    await fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(val()).toBeCloseTo(3, 1));
    expect(document.querySelector(".val")).toBeNull();
  });

  it("double-click opens it too; with editing off it only shows the value for a moment, without asking to edit", async () => {
    const ask = vi.spyOn(store, "requireEditing");
    const { unmount } = render(FaceKnob, { node: node(), legend: "GAIN", look: "pedal" });
    await fireEvent.dblClick(screen.getByTestId("face-knob"));
    expect(await screen.findByTestId("face-knob-value-input")).toBeTruthy();
    unmount();
    store.editing = false;
    ask.mockClear();
    vi.useFakeTimers();
    try {
      render(FaceKnob, { node: node(), legend: "GAIN", look: "pedal" });
      await fireEvent.dblClick(screen.getByTestId("face-knob"));
      expect(screen.getByTestId("face-knob-peek").textContent).toBeTruthy();
      expect(screen.queryByTestId("face-knob-value-input")).toBeNull();
      expect(ask).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(2600);
      expect(screen.queryByTestId("face-knob-peek")).toBeNull();
    } finally { vi.useRealTimers(); }
  });
});

const tickAll = () => new Promise((r) => setTimeout(r, 30));
