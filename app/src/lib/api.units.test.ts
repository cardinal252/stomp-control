// Which pedal each desktop-app call goes to: the unit a store runs it under, else the pedal on screen.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.fn();
const listen = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: unknown[]) => invoke(...a) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: (...a: unknown[]) => listen(...a) }));

import * as api from "./api";

beforeEach(() => {
  invoke.mockReset(); listen.mockReset();
  invoke.mockResolvedValue([]);
  listen.mockResolvedValue(() => {});
  (window as any).__TAURI_INTERNALS__ = {};
});
afterEach(() => {
  delete (window as any).__TAURI_INTERNALS__;
  api.setScreenUnit(() => "a");
});

describe("calls for several pedals", () => {
  it("names the unit only when it is not the default one", async () => {
    await api.refresh();
    expect(invoke).toHaveBeenLastCalledWith("refresh", undefined);
    await api.inUnit("b", () => api.refresh());
    expect(invoke).toHaveBeenLastCalledWith("refresh", { unit: "b" });
    await api.inUnit("c", () => api.selectPreset("X"));
    expect(invoke).toHaveBeenLastCalledWith("select_preset", { name: "X", unit: "c" });
  });

  it("sends a call made outside a store to the pedal on screen", async () => {
    api.setScreenUnit(() => "d");
    await api.refresh();
    expect(invoke).toHaveBeenLastCalledWith("refresh", { unit: "d" });
    expect(api.currentUnit()).toBe("d");
    expect(api.inUnit("b", () => api.currentUnit())).toBe("b");
    expect(api.currentUnit()).toBe("d");
  });

  it("keeps the unit across the awaits before a call (tuner, uploads)", async () => {
    const stop = await api.inUnit("b", () => api.startTuner(() => {}, () => {}));
    expect(invoke).toHaveBeenCalledWith("start_tuner", { unit: "b" });
    stop();
    invoke.mockResolvedValue([]);
    await api.inUnit("c", () => api.uploadIr(3, "x", "id", () => {}));
    expect(invoke).toHaveBeenLastCalledWith("upload_ir", { slot: 3, name: "x", id: "id", unit: "c" });
  });

  it("sends writes made in the same tick as one message per pedal", async () => {
    invoke.mockImplementation(async (cmd: string, args: { path?: string; value?: unknown; items?: { path: string; value: unknown }[] }) =>
      cmd === "write_value" ? [{ path: args.path, value: args.value }] : args.items!.map((i) => ({ change: i, error: null })));
    const w = await Promise.all([
      api.inUnit("b", () => api.writeValue("p1", 1)),
      api.writeValue("p2", 2),
      api.inUnit("b", () => api.writeValue("p3", 3)),
    ]);
    expect(w.map((c) => c[0].path)).toEqual(["p1", "p2", "p3"]);
    expect(invoke.mock.calls).toEqual([
      ["write_values", { items: [{ path: "p1", value: 1 }, { path: "p3", value: 3 }], unit: "b" }],
      ["write_value", { path: "p2", value: 2 }],
    ]);
  });
});
