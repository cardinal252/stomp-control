// Press and hold to type a value, on every numeric control; the grid's click and double-click; the model picker's focus.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { tick } from "svelte";
import fx from "../public/tree.json";
import App from "./App.svelte";
import Dial from "./components/Dial.svelte";
import Fader from "./components/Fader.svelte";
import FaceFader from "./components/FaceFader.svelte";
import FaceKnob from "./components/FaceKnob.svelte";
import ModelRow from "./components/ModelRow.svelte";
import Param from "./components/Param.svelte";
import { HOLD_MS, LongPress, afterPress } from "./lib/longpress";
import { store } from "./lib/store.svelte";

const GAIN = "root\\app\\amp\\gain";
const node = () => store.tree!.get(GAIN)!;
const val = () => Number(node().value);
const at = { pointerId: 1, button: 0, clientX: 10 };

beforeEach(async () => {
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(fx))));
  await store.connect("sim");
  store.setEditing(true);
  vi.useFakeTimers();
});
afterEach(async () => { cleanup(); vi.useRealTimers(); store.controlStyle = "dials"; await store.disconnect(); vi.unstubAllGlobals(); });

const controls = [
  ["dial", () => render(Dial, { node: node() }), "dial", "dial-value-input"],
  ["fader", () => render(Fader, { node: node() }), "fader", "fader-value-input"],
  ["faceplate knob", () => render(FaceKnob, { node: node(), legend: "G", look: "dome" }), "face-knob", "face-knob-value-input"],
  ["wah treadle", () => render(FaceKnob, { node: node(), legend: "G", look: "treadle" }), "face-treadle", "face-knob-value-input"],
  ["faceplate fader", () => render(FaceFader, { node: node(), legend: "G" }), "face-fader", "face-fader-value-input"],
  ["slider", () => { store.controlStyle = "sliders"; render(Param, { node: node() }); }, "slider", "param-value-input"],
  ["value itself", () => render(Dial, { node: node() }), "dial-value", "dial-value-input"],
] as const;

describe("press and hold", () => {
  it.each(controls)("%s: opens the typing box, focused on release, with the value untouched", async (_n, mount, id, box) => {
    mount();
    const el = screen.getByTestId(id), before = val();
    await fireEvent.pointerDown(el, { ...at, clientY: 100 });
    await fireEvent.pointerMove(el, { ...at, clientY: 102 }); // a finger is never quite still
    vi.advanceTimersByTime(HOLD_MS - 1);
    await tick();
    expect(screen.queryByTestId(box)).toBeNull();
    vi.advanceTimersByTime(1);
    await tick();
    const input = screen.getByTestId(box);
    expect(document.activeElement).not.toBe(input);
    await fireEvent.pointerMove(el, { ...at, clientY: 20 }); // moving after the hold does not turn it
    await fireEvent.pointerUp(el, { ...at, clientY: 20 });
    expect(document.activeElement).toBe(input);
    expect(val()).toBe(before);
  });

  it.each(controls)("%s: a drag or a short press does not open it", async (_n, mount, id, box) => {
    mount();
    const el = screen.getByTestId(id);
    await fireEvent.pointerDown(el, { ...at, clientY: 100 });
    await fireEvent.pointerMove(el, { ...at, clientY: 80 });
    vi.advanceTimersByTime(HOLD_MS * 2);
    await fireEvent.pointerUp(el, { ...at, clientY: 80 });
    await fireEvent.pointerDown(el, { ...at, clientY: 100 });
    vi.advanceTimersByTime(100);
    await fireEvent.pointerCancel(el, { ...at, clientY: 100 });
    vi.advanceTimersByTime(HOLD_MS * 2);
    await tick();
    expect(screen.queryByTestId(box)).toBeNull();
  });

  it("the slider keeps back the browser's jump: dropped by a hold, sent by a tap", async () => {
    store.controlStyle = "sliders";
    render(Param, { node: node() });
    const s = screen.getByTestId("slider") as HTMLInputElement, before = val(), pos = s.value;
    await fireEvent.pointerDown(s, { ...at, clientY: 5 });
    await fireEvent.input(s, { target: { value: "0.9" } });
    expect(val()).toBe(before);
    vi.advanceTimersByTime(HOLD_MS);
    await fireEvent.pointerUp(s, { ...at, clientY: 5 });
    expect(val()).toBe(before);
    expect(s.value).toBe(pos);
    await fireEvent.pointerDown(s, { ...at, clientY: 5 });
    await fireEvent.input(s, { target: { value: "0.9" } });
    await fireEvent.pointerUp(s, { ...at, clientY: 5 });
    expect(val()).not.toBe(before);
  });

  it("a touch hold reported as a context menu counts as the hold; Ctrl+click and a locked dial do nothing", async () => {
    render(Dial, { node: node() });
    const d = screen.getByTestId("dial");
    await fireEvent.pointerDown(d, { ...at, clientY: 5, ctrlKey: true });
    vi.advanceTimersByTime(HOLD_MS * 2);
    await fireEvent.pointerUp(d, { ...at, clientY: 5 });
    expect(await fireEvent.contextMenu(d)).toBe(true); // a real right-click is left alone
    store.setEditing(false);
    await tick();
    await fireEvent.pointerDown(d, { ...at, clientY: 5 });
    vi.advanceTimersByTime(HOLD_MS * 2);
    await fireEvent.pointerUp(d, { ...at, clientY: 5 });
    await tick();
    expect(screen.queryByTestId("dial-value-input")).toBeNull();
    store.setEditing(true);
    await tick();
    await fireEvent.pointerDown(d, { ...at, clientY: 5 });
    expect(await fireEvent.contextMenu(d)).toBe(false);
    expect(screen.getByTestId("dial-value-input")).toBeTruthy();
    await fireEvent.pointerUp(d, { ...at, clientY: 5 });
  });
});

describe("grid clicks", () => {
  const mount = async () => { store.closeEditor(); render(App); await tick(); return screen.getAllByTestId("chain-slot"); };
  const on = (el: HTMLElement) => el.querySelector(".led")!.classList.contains("on");

  it("a single click opens the parameters once it cannot be a double-click", async () => {
    const [a] = await mount();
    await fireEvent.click(a, { detail: 1 });
    expect(store.selected).toBeNull();
    vi.advanceTimersByTime(300);
    expect(store.selected).not.toBeNull();
  });
  it("a double-click switches the block and leaves the editor closed", async () => {
    const [a] = await mount(), before = on(a);
    await fireEvent.click(a, { detail: 1 });
    await fireEvent.click(a, { detail: 2 });
    await fireEvent.dblClick(a);
    vi.advanceTimersByTime(1000);
    await tick();
    expect(on(a)).toBe(!before);
    expect(store.selected).toBeNull();
  });
  it("clicking another block meanwhile opens that one; with the editor open it is immediate", async () => {
    const [a, b, c] = await mount();
    await fireEvent.click(a, { detail: 1 });
    await fireEvent.click(b, { detail: 1 });
    vi.advanceTimersByTime(300);
    await tick();
    expect(b.getAttribute("aria-pressed")).toBe("true");
    await fireEvent.click(c, { detail: 1 });
    expect(c.getAttribute("aria-pressed")).toBe("true");
  });
});

describe("model picker", () => {
  it("does not focus the search box until something is typed", async () => {
    render(ModelRow, { node: store.tree!.get("root\\app\\amp\\model")! });
    await fireEvent.click(screen.getByTestId("model-row"));
    const search = screen.getByRole("searchbox"), pop = screen.getByRole("dialog");
    expect(document.activeElement).toBe(pop);
    await fireEvent.keyDown(pop, { key: "Tab" });
    expect(document.activeElement).toBe(pop);
    await fireEvent.keyDown(pop, { key: "c" });
    expect(document.activeElement).toBe(search);
  });
});

describe("a touch whose end is never reported", () => {
  it("does not hold back the typing boxes opened after it", () => {
    const ev = (type: string, id: number) => { const e = new MouseEvent(type, { bubbles: true }); Object.assign(e, { pointerId: id, pointerType: "touch", isPrimary: true }); return e as unknown as PointerEvent; };
    new LongPress(() => {}).start(ev("pointerdown", 41)); // its control goes away: no pointerup follows
    const ran = vi.fn();
    afterPress(ran);
    expect(ran).not.toHaveBeenCalled();
    window.dispatchEvent(ev("pointerdown", 42)); // the next touch
    expect(ran).toHaveBeenCalledOnce();
    window.dispatchEvent(ev("pointerup", 42));
    const next = vi.fn();
    afterPress(next);
    expect(next).toHaveBeenCalledOnce();
  });
});
