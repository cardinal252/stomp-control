// The pedal switcher and the MIDI bridge's pedal column, with the desktop shell mocked.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import fx from "../../public/tree.json";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async (cmd: string) => (cmd === "bridge_ports" ? ["Port A"] : undefined)) }));
import * as mod from "../lib/store.svelte";
import { pedals } from "../lib/store.svelte";
import PedalSwitcher from "./PedalSwitcher.svelte";
import MidiBridge from "./MidiBridge.svelte";

const first = mod.store;
beforeEach(async () => {
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(fx))));
  await first.connect("sim");
});
afterEach(async () => {
  cleanup();
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  for (const p of [...pedals.list]) if (p !== first) await pedals.remove(p.unit);
  pedals.activate("a");
  await first.disconnect(); vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear();
});

describe("pedal switcher", () => {
  it("adds a pedal, lists every pedal and switches between them", async () => {
    render(PedalSwitcher);
    expect(screen.queryByTestId("pedal-select")).toBeNull(); // one pedal: nothing to choose
    expect(screen.queryByTestId("pedal-close")).toBeNull(); // the first pedal cannot be closed
    await fireEvent.click(screen.getByTestId("pedal-add"));
    expect(pedals.active).toBe("b");
    cleanup();
    render(PedalSwitcher);
    const select = screen.getByTestId("pedal-select") as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual([first.name, "Pedal 2 (not connected)"]);
    await fireEvent.change(select, { target: { value: "a" } });
    expect(mod.store).toBe(first);
  });

  it("closes the pedal on screen", async () => {
    pedals.add();
    render(PedalSwitcher);
    await fireEvent.click(screen.getByTestId("pedal-close"));
    await vi.waitFor(() => expect(pedals.list).toHaveLength(1));
    expect(mod.store).toBe(first);
  });
});

describe("MIDI bridge with several pedals", () => {
  it("shows which pedal each rule acts on and gives a new rule the pedal on screen", async () => {
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    await first.setBridgeRules([{ channel: null, cc: 5, target: "root\\app\\reverb\\mix", min: 0, max: 100 }]);
    render(MidiBridge);
    expect(screen.queryByTestId("bridge-pedal")).toBeNull(); // one pedal: no column
    cleanup();
    const b = pedals.add()!;
    await b.connect("sim");
    render(MidiBridge);
    const pick = screen.getAllByTestId("bridge-pedal") as HTMLSelectElement[];
    expect(pick[0].value).toBe("a");
    await fireEvent.click(screen.getByTestId("bridge-add"));
    expect(b.bridgeRules.at(-1)?.unit).toBe("b");
    await fireEvent.change(screen.getAllByTestId("bridge-pedal")[0], { target: { value: "b" } });
    expect(b.bridgeRules[0].unit).toBe("b");
    await fireEvent.change(screen.getAllByTestId("bridge-pedal")[0], { target: { value: "a" } });
    expect(b.bridgeRules[0].unit).toBeUndefined();
  });
});
