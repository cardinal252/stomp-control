// The MIDI bridge's Bluetooth MIDI button, with the app shell mocked: Apple's screen on iPad, Audio MIDI Setup on
// macOS, nothing elsewhere. After either, the port list is read again so a newly connected controller shows up.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";

const shell = vi.hoisted(() => ({
  kind: "picker",
  ports: ["Network Session 1"],
  fail: false,
  handlers: new Map<string, () => void>(),
  calls: [] as string[],
}));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (cmd: string) => {
    shell.calls.push(cmd);
    if (cmd === "bridge_ports") return shell.ports;
    if (cmd === "bluetooth_midi_kind") return shell.kind;
    if (cmd === "bluetooth_midi_open" && shell.fail) throw new Error("no Bluetooth here");
    return undefined;
  }),
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async (name: string, h: () => void) => {
    shell.handlers.set(name, h);
    return () => shell.handlers.delete(name);
  }),
}));
import MidiBridge from "./MidiBridge.svelte";

const portReads = () => shell.calls.filter((c) => c === "bridge_ports").length;
beforeEach(() => {
  localStorage.clear();
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
  Object.assign(shell, { kind: "picker", ports: ["Network Session 1"], fail: false, calls: [] });
  shell.handlers.clear();
});
afterEach(() => {
  cleanup();
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  localStorage.clear();
});

describe("Bluetooth MIDI button", () => {
  it("on iPad opens Apple's screen and lists the ports again when it closes", async () => {
    render(MidiBridge);
    await fireEvent.click(await screen.findByTestId("bridge-bluetooth"));
    expect(screen.getByTestId("bridge-bluetooth-note").textContent).toMatch(/not in Settings › Bluetooth/);
    await waitFor(() => expect(shell.calls).toContain("bluetooth_midi_open"));
    const before = portReads();
    shell.ports = ["Network Session 1", "FootCtrl BLE"];
    shell.handlers.get("bluetooth-midi-closed")?.();
    expect(await screen.findByText("FootCtrl BLE")).toBeTruthy();
    expect(portReads()).toBe(before + 1);
    expect(shell.handlers.has("bluetooth-midi-closed")).toBe(false);
  });

  it("on macOS opens Audio MIDI Setup, says what to do there and lists the ports again when the window is back", async () => {
    shell.kind = "system";
    render(MidiBridge);
    expect(screen.queryByTestId("bridge-bluetooth-note")).toBeNull();
    await fireEvent.click(await screen.findByTestId("bridge-bluetooth"));
    expect((await screen.findByTestId("bridge-bluetooth-note")).textContent).toMatch(/Show MIDI Studio/);
    await fireEvent.click(screen.getByTestId("bridge-bluetooth"));
    // macOS never says it closed, so nothing waits for it: no listener is left behind per click.
    await waitFor(() => expect(shell.calls.filter((c) => c === "bluetooth_midi_open").length).toBe(2));
    expect(shell.handlers.has("bluetooth-midi-closed")).toBe(false);
    shell.ports = ["FootCtrl BLE"];
    await fireEvent.focus(window);
    expect(await screen.findByText("FootCtrl BLE")).toBeTruthy();
  });

  it("shows a failure to open and offers nothing where there is no Bluetooth MIDI screen", async () => {
    shell.fail = true;
    render(MidiBridge);
    await fireEvent.click(await screen.findByTestId("bridge-bluetooth"));
    expect((await screen.findByTestId("bridge-error")).textContent).toMatch(/no Bluetooth here/);
    expect(shell.handlers.has("bluetooth-midi-closed")).toBe(false);
    cleanup();
    shell.kind = "none";
    render(MidiBridge);
    await waitFor(() => expect(shell.calls.filter((c) => c === "bluetooth_midi_kind").length).toBe(2));
    expect(screen.queryByTestId("bridge-bluetooth")).toBeNull();
  });
});
