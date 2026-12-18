import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/svelte";

let last: unknown = "";
let fails = false;
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (cmd: string) => {
    if (cmd === "wifi_last_address") {
      if (fails) throw new Error("no app data folder");
      return last;
    }
    if (cmd === "available_sources") return ["usb", "ble", "wifi", "sim"];
    if (cmd === "scan") return [];
    return undefined;
  }),
}));

import ConnectScreen from "./components/ConnectScreen.svelte";
import { updates } from "./lib/updates.svelte";

const box = () => screen.getByTestId("wifi-address") as HTMLInputElement;

beforeEach(() => {
  last = "";
  fails = false;
  updates.available = null;
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
});
afterEach(() => {
  cleanup();
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
});

describe("Connection screen: the last Wi-Fi address", () => {
  it("fills the address box with the last address that connected", async () => {
    last = "192.168.1.20:5555";
    render(ConnectScreen);
    await waitFor(() => expect(box().value).toBe("192.168.1.20:5555"));
  });

  it("leaves the box empty when nothing is remembered or the memory cannot be read", async () => {
    render(ConnectScreen);
    await new Promise((r) => setTimeout(r, 20));
    expect(box().value).toBe("");
    cleanup();
    fails = true;
    render(ConnectScreen);
    await new Promise((r) => setTimeout(r, 20));
    expect(box().value).toBe("");
  });
});
