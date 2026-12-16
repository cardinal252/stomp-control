// The AMP Station (the original StompStation) has no router: its effects are fixed folders under root\app.
// The editor shows them as a read-only chain that can be selected and edited, never rearranged.
// Fixture: tests/fixtures/amp_station_tree.txt (structure only, from a user's unit report; placeholder names and values).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import raw from "../../tests/fixtures/amp_station_tree.txt?raw";
import App from "./App.svelte";
import SettingsView from "./components/SettingsView.svelte";
import { store } from "./lib/store.svelte";
import * as api from "./lib/api";
import { Tree, chainSlots, firmwareFamily, fixedBlocks, hasFixedChain, type RawNode } from "./lib/model";
import { ROUTER, chainItems, displayChain, fixedChain, parseChain } from "./lib/chain";

const nodes: RawNode[] = raw.split(/\r?\n/).filter(Boolean).map((l) => { const i = l.indexOf(":{"); return { path: l.slice(0, i), meta: JSON.parse(l.slice(i + 1)) }; });
const fx = { name: "AMP Station", version: "2.5.1", nodes };
const ORDER = ["gate", "exp", "comp", "amp", "eq", "ir", "mod", "delay", "reverb"].map((n) => `root\\app\\${n}`);

beforeEach(() => { vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(fx)))); Element.prototype.scrollIntoView = vi.fn(); });
afterEach(async () => { cleanup(); await store.disconnect(); vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); store.chainView = "grid"; });

async function connect() { render(App); await fireEvent.click(screen.getByTestId("connect-demo")); await waitFor(() => expect(store.status).toBe("connected")); }

describe("AMP Station: the fixed chain (model)", () => {
  const tree = new Tree(nodes);
  it("has no router, so there is no chain to write, only a fixed one to show", () => {
    expect(tree.get(ROUTER)).toBeUndefined();
    expect(parseChain(tree)).toBeNull();
    expect(hasFixedChain(tree)).toBe(true);
    expect(fixedBlocks(tree)).toEqual(ORDER); // the master (output) is not a chain block
    expect(chainSlots(tree).map((s) => s.path)).toEqual(ORDER);
    const c = fixedChain(tree)!;
    expect(c.readonly).toBe(true);
    expect(c.fixed.every(Boolean)).toBe(true);
    expect(displayChain(tree)).toEqual(c);
    expect(chainItems(c).map((it) => c.slots[it.slots[0]])).toEqual(ORDER); // no empty slots shown
  });
  it("a unit with a router never gets the fixed chain", () => {
    const pro = new Tree([...nodes, { path: ROUTER, meta: { type: "router", value: [Array.from({ length: 27 }, (_, i) => (i % 2 ? "s" : ""))] } }]);
    expect(fixedBlocks(pro)).toEqual([]);
    expect(hasFixedChain(pro)).toBe(false);
    expect(displayChain(pro)?.readonly).toBeUndefined();
  });
});

describe("AMP Station: editor", () => {
  it("shows the effects in order as a fixed chain, with no empty slots and no add or move targets", async () => {
    await connect();
    const tiles = screen.getAllByTestId("chain-slot");
    expect(tiles.map((b) => b.getAttribute("aria-label"))).toEqual(["Noise Gate", "Wah", "Compressor", "Amp", "EQ", "Cab IR", "Chorus", "Delay", "Reverb"]);
    expect(screen.getByTestId("fixed-chain").textContent).toBe("fixed order");
    expect(screen.getByTestId("chain-hint").textContent).toMatch(/fixed order/);
    expect(screen.queryAllByTestId("empty-slot")).toHaveLength(0);
    expect(screen.queryAllByTestId("wire-add")).toHaveLength(0);
    expect(tiles.every((b) => b.getAttribute("draggable") === "false")).toBe(true);
    expect(screen.getByTestId("pill-out")).toBeTruthy(); // the master stays reachable
  });

  it("selecting the amp opens its parameters, with its model picker", async () => {
    await connect();
    await fireEvent.click(screen.getAllByTestId("chain-slot")[3]);
    expect(store.selected).toBe("root\\app\\amp");
    expect(screen.getByTestId("block-title").textContent).toBe("Amp");
    const panel = screen.getByTestId("block-title").closest("section, aside, div")!.parentElement!;
    for (const label of ["Model", "Gain", "Sag", "Presence", "Volume"]) expect(within(panel).getAllByText(label).length).toBeGreaterThan(0);
    expect(within(panel).getAllByText("Amp model 1").length).toBeGreaterThan(0);
  });

  it("selecting the IR opens its IR picker and the Stereo IR folder", async () => {
    await connect();
    await fireEvent.click(screen.getAllByTestId("chain-slot")[5]);
    expect(store.selected).toBe("root\\app\\ir");
    expect(screen.getAllByText("IR (Mono - 1)").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Stereo IR").length).toBeGreaterThan(0);
    expect(screen.getAllByText("IR file 1").length).toBeGreaterThan(0);
  });

  it("the EQ (which has no on/off switch) and the master open too", async () => {
    await connect();
    await fireEvent.click(screen.getAllByTestId("chain-slot")[4]);
    expect(store.selected).toBe("root\\app\\eq");
    for (const label of ["Low", "Mid", "Treble", "Level"]) expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    await fireEvent.click(screen.getByTestId("pill-out"));
    expect(store.selected).toBe("root\\app\\output");
  });

  it("a parameter is written as on any unit", async () => {
    await connect();
    const write = vi.spyOn(api, "writeValue");
    const pick = vi.spyOn(api, "selectModel");
    store.select("root\\app\\amp");
    store.setValue("root\\app\\amp\\gain", 3);
    await waitFor(() => expect(write).toHaveBeenCalledWith("root\\app\\amp\\gain", 3));
    await store.selectModel("root\\app\\amp\\amp", "Amp model 2");
    expect(pick).toHaveBeenCalledWith("root\\app\\amp\\amp", "Amp model 2");
    expect(store.tree!.get("root\\app\\amp\\amp")!.value).toBe("Amp model 2");
  });

  it("the block menu offers Edit and on/off only: no replace, remove, add or routing", async () => {
    await connect();
    await fireEvent.contextMenu(screen.getAllByTestId("chain-slot")[3]);
    const menu = screen.getByTestId("chain-menu");
    expect(within(menu).getByTestId("menu-edit")).toBeTruthy();
    expect(within(menu).getByTestId("menu-toggle")).toBeTruthy();
    for (const id of ["menu-replace", "menu-remove", "menu-add", "menu-parallel", "menu-series"]) expect(within(menu).queryByTestId(id)).toBeNull();
    expect(menu.textContent).toMatch(/fixed order/);
  });

  it("moving, removing, swapping or adding never writes a router, and says why", async () => {
    await connect();
    const setChain = vi.spyOn(api, "setChain");
    expect(await store.moveBlock(0, 3)).toBe(false);
    expect(store.notice).toMatch(/fixed order/);
    expect(await store.removeBlock(1)).toBe(false);
    expect(await store.swapBlocks(0, 1)).toBe(false);
    expect(await store.setLink(0, true)).toBe(false);
    expect(await store.moveToWire(0, 4)).toBe(false);
    expect(await store.addBlock(9, { label: "Delay", desc: "Delay Engine" })).toBe(false);
    // keyboard: Delete and Shift+arrow on a tile only explain
    store.notice = "";
    await fireEvent.keyDown(screen.getAllByTestId("chain-slot")[2], { key: "Delete" });
    expect(store.notice).toMatch(/fixed order/);
    await fireEvent.keyDown(screen.getAllByTestId("chain-slot")[2], { key: "ArrowRight", shiftKey: true });
    expect(setChain).not.toHaveBeenCalled();
    expect(store.tree!.get(ROUTER)).toBeUndefined();
  });

  it("Faces shows one plate per effect and opens a block", async () => {
    store.setChainView("faces");
    await connect();
    const strip = await screen.findByTestId("face-strip");
    expect(strip.querySelectorAll("[data-plate]").length).toBe(ORDER.length);
    await fireEvent.click(screen.getAllByTestId("face-open")[0]);
    expect(store.selected).toBe(ORDER[0]);
  });
});

describe("AMP Station: firmware check", () => {
  const named = (name: string, extra: RawNode[] = []) => new Tree([{ path: "root\\sys\\_name", meta: { type: "item", value: name } }, ...extra]);
  it("knows the PRO and the Core, and no other unit", () => {
    expect(firmwareFamily(named("StompStation PRO"))).toBe("pro");
    expect(firmwareFamily(named("StompStation CORE"))).toBe("core");
    expect(firmwareFamily(named("AMP Station"))).toBeNull();
    expect(firmwareFamily(new Tree(nodes))).toBeNull();
    expect(firmwareFamily(new Tree(nodes.filter((n) => n.path !== "root\\sys\\_name")))).toBeNull(); // no name, no router
    expect(firmwareFamily(new Tree([]))).toBe("pro"); // nothing known: as before
  });
  it("Settings > About says why there is no check for this unit, and never asks the vendor's page", async () => {
    await store.connect("sim");
    store.setDevMode(true);
    try {
      render(SettingsView);
      await fireEvent.click(await screen.findByRole("button", { name: /About/ }));
      expect(screen.getByTestId("firmware-other").textContent).toMatch(/This unit \(AMP Station\) is neither/);
      expect(screen.queryByTestId("firmware-check")).toBeNull();
      expect(screen.queryByTestId("firmware-status")).toBeNull();
      expect(screen.queryByTestId("fw-choose")).toBeNull();
    } finally {
      store.setDevMode(false);
    }
  });
});
