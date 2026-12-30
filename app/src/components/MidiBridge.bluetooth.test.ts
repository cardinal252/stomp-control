// The MIDI bridge's Bluetooth MIDI button, with the app shell mocked: Apple's screen on iPad, Audio MIDI Setup on
// macOS, the app's own list on Android, nothing elsewhere. After each, the port list is read again so a newly connected controller shows up.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";

const shell = vi.hoisted(() => ({
  kind: "picker",
  ports: ["Network Session 1"],
  fail: false,
  handlers: new Map<string, () => void>(),
  calls: [] as string[],
  ready: "ready",
  found: [] as { id: string; name: string; connected: boolean; known: boolean }[],
  known: [] as { id: string; name: string; connected: boolean; known: boolean }[],
  linkFails: false,
}));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (cmd: string, args?: { id?: string }) => {
    shell.calls.push(cmd);
    if (cmd === "bridge_ports") return shell.ports;
    if (cmd === "bluetooth_midi_kind") return shell.kind;
    if (cmd === "bluetooth_midi_open" && shell.fail) throw new Error("no Bluetooth here");
    if (cmd === "bluetooth_prepare") return shell.ready;
    if (cmd === "bluetooth_midi_scan") return shell.found;
    if (cmd === "bluetooth_midi_known") return shell.known;
    if (cmd === "bluetooth_midi_connect") {
      if (shell.linkFails) throw "The controller did not answer";
      const c = shell.found.find((x) => x.id === args?.id)!;
      shell.known = [{ ...c, connected: true, known: true }];
      shell.ports = [...shell.ports, c.name];
    }
    if (cmd === "bluetooth_midi_disconnect") Object.assign(shell, { ports: [], known: [] });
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
  Object.assign(shell, { kind: "picker", ports: ["Network Session 1"], fail: false, calls: [], ready: "ready", found: [], known: [], linkFails: false });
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

  it("on Android lists the controllers in reach, connects one as an input and disconnects it", async () => {
    Object.assign(shell, { kind: "list", ports: [], found: [{ id: "AA:BB", name: "FootCtrl BLE", connected: false, known: false }] });
    render(MidiBridge);
    expect((await screen.findByTestId("bridge-bluetooth-note")).textContent).toMatch(/not in Android's Bluetooth settings/);
    expect(shell.calls).not.toContain("bluetooth_prepare"); // the permission is asked for on the press, not before
    await fireEvent.click(screen.getByTestId("bridge-bluetooth"));
    expect((await screen.findByTestId("bt-controller")).textContent).toContain("FootCtrl BLE");
    expect(shell.calls).not.toContain("bluetooth_midi_open");
    await fireEvent.click(screen.getByTestId("bt-link"));
    expect((await screen.findByTestId("bridge-port-row")).textContent).toContain("FootCtrl BLE");
    await waitFor(() => expect(screen.getByTestId("bt-link").textContent).toBe("Disconnect"));
    await fireEvent.click(screen.getByTestId("bt-link"));
    await waitFor(() => expect(screen.queryByTestId("bridge-port-row")).toBeNull());
    expect(screen.getByTestId("bt-link").textContent).toBe("Connect");
  });

  it("on Android follows a remembered controller as it drops out and comes back, and forgets it on request", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const c = { id: "AA:BB", name: "FootCtrl BLE", connected: true, known: true };
      Object.assign(shell, { kind: "list", ports: [c.name], known: [c] });
      render(MidiBridge);
      expect((await screen.findByTestId("bt-link")).textContent).toBe("Disconnect"); // listed without a search
      Object.assign(shell, { ports: [], known: [{ ...c, connected: false }] });
      await vi.advanceTimersByTimeAsync(3000);
      expect((await screen.findByTestId("bt-waiting")).textContent).toMatch(/reconnects by itself/);
      await waitFor(() => expect(screen.queryByTestId("bridge-port-row")).toBeNull());
      Object.assign(shell, { ports: [c.name], known: [c] });
      await vi.advanceTimersByTimeAsync(3000);
      expect((await screen.findByTestId("bridge-port-row")).textContent).toContain(c.name);
      expect(screen.queryByTestId("bt-waiting")).toBeNull();
      Object.assign(shell, { ports: [], known: [{ ...c, connected: false }] });
      await vi.advanceTimersByTimeAsync(3000);
      await waitFor(() => expect(screen.getByTestId("bt-link").textContent).toBe("Forget"));
      await fireEvent.click(screen.getByTestId("bt-link"));
      await waitFor(() => expect(screen.queryByTestId("bt-controller")).toBeNull());
      expect(shell.calls).toContain("bluetooth_midi_disconnect");
      expect(shell.calls).not.toContain("bluetooth_midi_connect");
      expect(shell.calls).not.toContain("bluetooth_prepare");
      cleanup();
      const reads = () => shell.calls.filter((x) => x === "bluetooth_midi_known").length;
      const n = reads();
      await vi.advanceTimersByTimeAsync(9000);
      expect(reads()).toBe(n); // the card is closed, so nothing asks any more
    } finally { vi.useRealTimers(); }
  });

  it("on Android says why nothing is listed: no permission, nothing in reach, or no answer", async () => {
    Object.assign(shell, { kind: "list", ready: "denied" });
    render(MidiBridge);
    await fireEvent.click(await screen.findByTestId("bridge-bluetooth"));
    expect((await screen.findByTestId("bridge-error")).textContent).toMatch(/not allowed to use Bluetooth/);
    expect(shell.calls).not.toContain("bluetooth_midi_scan");
    shell.ready = "ready";
    await fireEvent.click(screen.getByTestId("bridge-bluetooth"));
    expect(await screen.findByTestId("bt-none")).toBeTruthy();
    Object.assign(shell, { linkFails: true, found: [{ id: "AA:BB", name: "FootCtrl BLE", connected: false, known: false }] });
    await fireEvent.click(screen.getByTestId("bridge-bluetooth"));
    await fireEvent.click(await screen.findByTestId("bt-link"));
    expect((await screen.findByTestId("bridge-error")).textContent).toBe("FootCtrl BLE: The controller did not answer");
    expect(screen.getByTestId("bt-link").textContent).toBe("Connect");
  });

  it("on Windows opens the Bluetooth settings and lists the ports again when the window is back", async () => {
    shell.kind = "settings";
    render(MidiBridge);
    await fireEvent.click(await screen.findByTestId("bridge-bluetooth"));
    expect((await screen.findByTestId("bridge-bluetooth-note")).textContent).toMatch(/Windows' Bluetooth settings/);
    expect(shell.calls).toContain("bluetooth_midi_open");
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
