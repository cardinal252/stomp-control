// The pedal switcher and the MIDI bridge's pedal column, with the desktop shell mocked.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import fx from "../../public/tree.json";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async (cmd: string) => (cmd === "bridge_ports" ? ["Port A"] : undefined)) }));
import * as mod from "../lib/store.svelte";
import { pedals } from "../lib/store.svelte";
import { resetPedals } from "../lib/pedals.testkit";
import PedalSwitcher from "./PedalSwitcher.svelte";
import MidiBridge from "./MidiBridge.svelte";
import ConnectScreen from "./ConnectScreen.svelte";

const first = mod.store;
beforeEach(async () => {
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(fx))));
  await first.connect("sim");
});
afterEach(async () => {
  cleanup();
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  await resetPedals(first);
  await first.disconnect(); vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear();
});

describe("pedal switcher", () => {
  const rows = () => screen.getAllByTestId("pedal-row").map((r) => r.querySelector(".label")!.textContent);
  it("is just the add button with one pedal, then a menu that lists, switches and adds", async () => {
    render(PedalSwitcher);
    expect(screen.queryByTestId("pedal-menu")).toBeNull();
    await fireEvent.click(screen.getByTestId("pedal-add"));
    expect(pedals.active).toBe("b");
    await fireEvent.click(screen.getByTestId("pedal-menu"));
    expect(rows()).toEqual([first.name, "Pedal 2"]);
    expect(screen.getAllByTestId("pedal-row")[1].textContent).toContain("Not connected");
    expect(screen.getAllByTestId("pedal-pick")[1].getAttribute("aria-checked")).toBe("true");
    await fireEvent.click(screen.getAllByTestId("pedal-pick")[0]);
    expect(mod.store).toBe(first);
    expect(screen.queryByTestId("pedal-pop")).toBeNull(); // picking closes the menu
    await fireEvent.click(screen.getByTestId("pedal-menu"));
    await fireEvent.click(screen.getByTestId("pedal-add"));
    expect(pedals.list.map((p) => p.unit)).toEqual(["a", "b", "c"]);
  });

  it("shows Back on an added pedal's connect screen, which returns to the first pedal", async () => {
    pedals.add();
    render(ConnectScreen);
    const back = screen.getByTestId("connect-back");
    expect(back.textContent).toContain(`Back to ${first.name}`);
    await fireEvent.click(back);
    await vi.waitFor(() => expect(pedals.list).toEqual([first]));
    expect(mod.store).toBe(first);
    cleanup();
    await first.disconnect();
    render(ConnectScreen); // the only pedal: no Back
    expect(screen.queryByTestId("connect-back")).toBeNull();
  });

  it("removes any pedal from the menu, the first one included, while another stays", async () => {
    const b = pedals.add()!;
    await b.connect("sim");
    pedals.activate("a");
    render(PedalSwitcher);
    await fireEvent.click(screen.getByTestId("pedal-menu"));
    expect(screen.getAllByTestId("pedal-remove")[0].getAttribute("aria-label")).toBe(`Remove ${pedals.label(first)}`);
    await fireEvent.click(screen.getAllByTestId("pedal-remove")[0]);
    await vi.waitFor(() => expect(pedals.list).toEqual([b]));
    expect(mod.store).toBe(b);
    expect(first.tree).toBeNull(); // it was disconnected
    expect(screen.queryByTestId("pedal-menu")).toBeNull(); // one pedal left: back to the add button
    expect(await pedals.remove("b")).toBe(false); // the last pedal stays
    // adding takes the lowest free slot again
    const again = pedals.add()!;
    expect(again.unit).toBe("a");
    expect(pedals.list.map((p) => p.unit)).toEqual(["a", "b"]);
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
