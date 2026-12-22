import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import fx from "../../public/tree.json";
import App from "../App.svelte";
import * as api from "../lib/api";
import { store } from "../lib/store.svelte";
import LockPasswordCard from "./LockPasswordCard.svelte";

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(fx))));
});
afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  store.setDevMode(false);
  await store.disconnect();
  vi.unstubAllGlobals();
});

async function openDevice() {
  render(App);
  await fireEvent.click(screen.getByTestId("connect-demo"));
  await screen.findByTestId("chain");
  store.editing = true;
  await fireEvent.click(screen.getByTestId("open-settings"));
  await screen.findByTestId("settings");
  await fireEvent.click(within(screen.getByRole("navigation", { name: "Settings sections" })).getByText("Device"));
  await screen.findByTestId("lock-card");
  await waitFor(() => expect(status()).toBe("Not set"));
}
const status = () => screen.getByTestId("lock-status").textContent;
const input = (id: string) => screen.getByTestId(id) as HTMLInputElement;
const button = (id: string) => screen.getByTestId(id) as HTMLButtonElement;
async function type(a: string, b: string) {
  await fireEvent.input(input("lock-password"), { target: { value: a } });
  await fireEvent.input(input("lock-repeat"), { target: { value: b } });
}

describe("Pedal password card (Settings, Device)", () => {
  it("sets, changes and removes the password in the demo, and clears what was typed", async () => {
    await openDevice();
    expect(input("lock-password").type).toBe("password");
    expect(input("lock-repeat").type).toBe("password");
    expect(button("lock-save").disabled).toBe(true);
    expect(screen.queryByTestId("lock-remove")).toBeNull();
    await type("throwaway", "throwaway");
    await fireEvent.click(button("lock-save"));
    await waitFor(() => expect(status()).toBe("Set"));
    expect(input("lock-password").value + input("lock-repeat").value).toBe("");
    expect(button("lock-save").textContent).toBe("Change password");
    await fireEvent.click(button("lock-remove"));
    await fireEvent.click(button("lock-remove-cancel"));
    expect(status()).toBe("Set");
    await fireEvent.click(button("lock-remove"));
    await fireEvent.click(button("lock-remove-confirm"));
    await waitFor(() => expect(status()).toBe("Not set"));
  });
  it("sends nothing when the two do not match", async () => {
    await openDevice();
    const send = vi.spyOn(api, "setLockPassword");
    await type("throwaway", "throwawai");
    await fireEvent.click(button("lock-save"));
    expect((await screen.findByTestId("lock-error")).textContent).toContain("do not match");
    expect(send).not.toHaveBeenCalled();
  });
  it("sends nothing while editing is locked", async () => {
    await openDevice();
    const send = vi.spyOn(api, "setLockPassword");
    store.editing = false;
    await type("throwaway", "throwaway");
    await fireEvent.click(button("lock-save"));
    expect(send).not.toHaveBeenCalled();
  });
  it("shows why a change failed and keeps what was typed", async () => {
    await openDevice();
    vi.spyOn(api, "setLockPassword").mockRejectedValueOnce("the pedal did not take the password change");
    await type("throwaway", "throwaway");
    await fireEvent.click(button("lock-save"));
    expect((await screen.findByTestId("lock-error")).textContent).toContain("did not take");
    expect(input("lock-password").value).toBe("throwaway");
    expect(status()).toBe("Not set");
  });
  it("is hidden on a real pedal, and off with the reason under Development features", async () => {
    await openDevice();
    store.source = "usb";
    await waitFor(() => expect(screen.queryByTestId("lock-card")).toBeNull());
    store.setDevMode(true);
    await screen.findByTestId("lock-card");
    await waitFor(() => expect(status()).toBe("Not set"));
    expect(input("lock-password").disabled).toBe(true);
    expect(button("lock-save").disabled).toBe(true);
    expect(screen.getByTestId("lock-note").textContent).toContain("simulator only");
  });
  it("shows a locked pedal as locked and read-only", async () => {
    vi.spyOn(api, "pedalLockState").mockResolvedValue("locked");
    render(App);
    await fireEvent.click(screen.getByTestId("connect-demo"));
    await screen.findByTestId("chain");
    store.editing = true;
    await fireEvent.click(screen.getByTestId("open-settings"));
    await screen.findByTestId("settings");
    await fireEvent.click(within(screen.getByRole("navigation", { name: "Settings sections" })).getByText("Device"));
    await screen.findByTestId("lock-card");
    await waitFor(() => expect(status()).toBe("Locked"));
    expect(input("lock-password").disabled).toBe(true);
    expect(button("lock-save").disabled).toBe(true);
    expect(button("lock-remove").disabled).toBe(true);
    expect(screen.getByTestId("lock-note").textContent).toContain("cannot unlock");
  });
  it("stays off when the state cannot be read", async () => {
    vi.spyOn(api, "hasLockPassword").mockRejectedValueOnce(new Error("timed out"));
    render(LockPasswordCard);
    expect((await screen.findByTestId("lock-error")).textContent).toBe("timed out");
    expect(input("lock-password").disabled).toBe(true);
  });
});
