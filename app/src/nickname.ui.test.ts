import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import fx from "../public/tree.json";

let found: unknown[] = [];
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (cmd: string) => {
    if (cmd === "scan") return found;
    if (cmd === "available_sources") return ["usb", "ble", "wifi", "sim"];
    if (cmd === "wifi_last_address") return "";
    return undefined;
  }),
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));

import SettingsView from "./components/SettingsView.svelte";
import ConnectScreen from "./components/ConnectScreen.svelte";
import { store } from "./lib/store.svelte";
import { loadNicknames, nicknameFor, saveNickname, NICKNAME_MAX } from "./lib/prefs";
import { updates } from "./lib/updates.svelte";

const shell = (on: boolean) => {
  if (on) (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
  else delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
};

beforeEach(() => {
  localStorage.clear();
  found = [];
  updates.available = null;
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(fx))));
});
afterEach(async () => {
  cleanup();
  shell(false);
  await store.disconnect();
  vi.unstubAllGlobals();
});

describe("Unit nicknames (kept on this device, keyed by a hash of the unit's id)", () => {
  it("are saved trimmed and short, cleared when empty, and survive bad storage", () => {
    expect(nicknameFor(null)).toBe("");
    expect(saveNickname("k1", "  Stage left\n ")).toBe(true);
    expect(nicknameFor("k1")).toBe("Stage left");
    saveNickname("k2", "x".repeat(NICKNAME_MAX + 10));
    expect(nicknameFor("k2")).toHaveLength(NICKNAME_MAX);
    saveNickname("k1", "   ");
    expect(loadNicknames()).toEqual({ k2: "x".repeat(NICKNAME_MAX) });
    localStorage.setItem("stomp.nicknames", "[not json");
    expect(loadNicknames()).toEqual({});
    localStorage.setItem("stomp.nicknames", JSON.stringify({ a: 1, b: "Rehearsal room", c: "" }));
    expect(loadNicknames()).toEqual({ b: "Rehearsal room" });
  });

  it("can be set in Settings > Device for the connected unit, and are dropped on disconnect", async () => {
    await store.connect("sim");
    store.unitKey = "k-pro"; // the browser demo has no key; a pedal's comes from the desktop app
    render(SettingsView);
    await fireEvent.click(await screen.findByRole("button", { name: /Device/ }));
    const box = screen.getByTestId("nickname") as HTMLInputElement;
    expect(box.value).toBe("");
    await fireEvent.change(box, { target: { value: "Stage left" } });
    expect(store.nickname).toBe("Stage left");
    expect(nicknameFor("k-pro")).toBe("Stage left");
    await store.disconnect();
    expect(store.unitKey).toBeNull();
    expect(store.nickname).toBe("");
  });

  it("hides the box when the unit's key is unknown", async () => {
    await store.connect("sim");
    render(SettingsView);
    await fireEvent.click(await screen.findByRole("button", { name: /Device/ }));
    expect(screen.queryByTestId("nickname")).toBeNull();
  });

  it("shows the nickname on the start screen in place of the unit's name", async () => {
    saveNickname("k-pro", "Stage left");
    found = [
      { source: "wifi", name: "StompStation PRO", address: "192.168.1.20:8080", signal: null, key: "k-pro" },
      { source: "wifi", name: "StompStation", address: "192.168.1.21:8080", signal: null, key: "k-other" },
    ];
    shell(true);
    render(ConnectScreen);
    await waitFor(() => expect(screen.getAllByTestId("found-name")).toHaveLength(2));
    const names = screen.getAllByTestId("found-name").map((n) => n.textContent);
    expect(names).toEqual(["Stage left", "StompStation"]);
    expect(document.body.textContent).toContain("StompStation PRO ·");
  });
});
