// Android's Bluetooth: the permission, a switched-off adapter and the words for each (bluetooth.rs, BluetoothPlugin.kt).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";

let state: string | undefined = "ready";
const calls: { cmd: string; args?: Record<string, unknown> }[] = [];
vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (cmd: string, args?: Record<string, unknown>) => {
    calls.push({ cmd, args });
    if (cmd === "bluetooth_prepare") return state;
    if (cmd === "bluetooth_default") return false;
    if (cmd === "available_sources") return ["ble", "wifi", "sim"];
    if (cmd === "scan") return [];
    if (cmd === "connect") throw new Error("reached the pedal");
    return null;
  },
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));
import ConnectScreen from "./components/ConnectScreen.svelte";
import * as api from "./lib/api";
import { t } from "./lib/i18n.svelte";

const scans = () => calls.filter((c) => c.cmd === "scan").map((c) => c.args?.bluetooth);

describe("Bluetooth on Android", () => {
  beforeEach(() => {
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    calls.length = 0;
    state = "ready";
  });

  it("asks only when Bluetooth is asked for, not when the app opens", async () => {
    render(ConnectScreen);
    await waitFor(() => expect(scans()).toEqual([false]));
    expect(calls.some((c) => c.cmd === "bluetooth_prepare")).toBe(false);
    await waitFor(() => expect((screen.getByTestId("scan-bluetooth") as HTMLButtonElement).disabled).toBe(false));
    await fireEvent.click(screen.getByTestId("scan-bluetooth"));
    await waitFor(() => expect(scans()).toEqual([false, true]));
    expect(calls.find((c) => c.cmd === "bluetooth_prepare")?.args).toEqual({ ask: true });
    expect(screen.queryByTestId("bt-problem")).toBeNull();
  });

  it("when refused, says what to do, still looks on the network, and can be tried again", async () => {
    state = "denied";
    render(ConnectScreen);
    await waitFor(() => expect((screen.getByTestId("scan-bluetooth") as HTMLButtonElement).disabled).toBe(false));
    await fireEvent.click(screen.getByTestId("scan-bluetooth"));
    await waitFor(() => expect(screen.getByTestId("bt-problem").textContent).toBe(t("connect.bt.denied")));
    await waitFor(() => expect(scans()).toEqual([false, false]));
    await waitFor(() => expect((screen.getByTestId("scan-bluetooth") as HTMLButtonElement).disabled).toBe(false));
    state = "ready";
    await fireEvent.click(screen.getByTestId("scan-bluetooth"));
    await waitFor(() => expect(scans()).toEqual([false, false, true]));
    expect(screen.queryByTestId("bt-problem")).toBeNull();
  });

  it("a connect or unit report over Bluetooth stops with the reason; other transports never ask", async () => {
    for (const s of ["denied", "off", "location-off", "missing", "failed"] as const) {
      state = s;
      const words = t(`connect.bt.${s}`);
      expect(words).not.toContain("connect.bt");
      await expect(api.connect("ble")).rejects.toThrow(words);
      await expect(api.unitReportData("ble")).rejects.toThrow(words);
    }
    expect(calls.every((c) => c.cmd === "bluetooth_prepare")).toBe(true);
    calls.length = 0;
    await expect(api.connect("wifi", "1.2.3.4:5")).rejects.toThrow("reached the pedal");
    expect(calls.map((c) => c.cmd)).toEqual(["connect"]);
    state = "ready";
    await expect(api.connect("ble")).rejects.toThrow("reached the pedal");
  });
});
