// Library > Presets (rename, LED colour, load, delete) and the lists firmware 2.5.3 added to the Models and IRs tab.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import fx from "../public/tree.json";
import App from "./App.svelte";
import { librarySheet } from "./lib/librarysheet.svelte";
import { models } from "./lib/models.svelte";
import { PNAM_AMP_LIST, PNAM_DRIVE_LIST, PRESET_COLOR, VXAMP_LIST } from "./lib/policy";
import { store } from "./lib/store.svelte";

const val = (p: string) => store.tree!.get(p)!.value;
const slots = () => val("root\\presets") as string[];
const active = () => val("root\\app\\preset") as string;
const row = (name: string) => screen.getAllByTestId("pr-item").find((r) => within(r).queryByText(name))!;

beforeEach(async () => {
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(fx))));
  await store.connect("sim");
  store.setEditing(true);
  store.setlists = { lists: [], active: null };
});
afterEach(async () => {
  cleanup();
  librarySheet.close();
  models.reset();
  await store.disconnect();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function rename(name: string, to: string) {
  await fireEvent.click(within(row(name)).getByTestId("pr-rename"));
  const input = await screen.findByTestId("name-input");
  await waitFor(() => expect((input as HTMLInputElement).value).toBe(name));
  await fireEvent.input(input, { target: { value: to } });
  await fireEvent.click(screen.getByTestId("name-ok"));
}

describe("Library > Presets", () => {
  it("lists the stored presets and renames one, which setlists follow", async () => {
    render(App);
    librarySheet.show("presets");
    await screen.findByTestId("pr-items");
    expect(screen.getAllByTestId("pr-item")).toHaveLength(slots().filter(Boolean).length);
    const old = active(), slot = slots().indexOf(old), before = [...slots()];
    const list = store.createSetlist("Gig");
    store.addToSetlist(list, old);
    await rename(old, "Fresh Name");
    await waitFor(() => expect(slots()[slot]).toBe("Fresh Name"));
    expect(active()).toBe("Fresh Name");
    expect(slots().filter((n, i) => n !== before[i])).toEqual(["Fresh Name"]);
    expect(store.setlists.lists[0].items[0].preset).toBe("Fresh Name");
    expect(store.dirty).toBe(false);
    expect(screen.queryByTestId("name-dialog")).toBeNull();
  });

  it("refuses a name that is taken, but not another case of its own", async () => {
    render(App);
    librarySheet.show("presets");
    await screen.findByTestId("pr-items");
    const [a, b] = slots().filter(Boolean);
    await rename(a, b.toUpperCase());
    expect(store.writeError).toContain("already exists");
    expect(slots()).toContain(a);
    store.cancelStore();
    await waitFor(() => expect(screen.queryByTestId("name-dialog")).toBeNull());
    await rename(a, a.toUpperCase());
    await waitFor(() => expect(slots()).toContain(a.toUpperCase()));
  });

  it("Escape in the name box leaves the Library open", async () => {
    render(App);
    librarySheet.show("presets");
    await screen.findByTestId("pr-items");
    await fireEvent.click(within(row(active())).getByTestId("pr-rename"));
    await fireEvent.keyDown(await screen.findByTestId("name-input"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("name-dialog")).toBeNull());
    expect(librarySheet.open).toBe(true);
  });

  it("sets the loaded preset's colour, an edit that needs a save, and does not rename it with unsaved edits", async () => {
    render(App);
    librarySheet.show("presets");
    await screen.findByTestId("pr-items");
    await fireEvent.click(within(row(active())).getByTestId("pr-colour"));
    await fireEvent.click(within(screen.getByTestId("pr-items")).getByTestId("colour-00b6ff"));
    await waitFor(() => expect(val(PRESET_COLOR)).toBe("00b6ff"));
    expect(store.dirty).toBe(true);
    store.beginRename(slots().indexOf(active()));
    expect(store.nameDialog).toBeNull();
    await store.savePreset();
    const home = active(), other = slots().find((n) => n && n !== home)!;
    await store.selectPreset(other);
    await store.selectPreset(home);
    expect(val(PRESET_COLOR)).toBe("00b6ff");
  });

  it("on a real pedal both work, and with editing locked neither does", async () => {
    render(App);
    store.source = "usb";
    librarySheet.show("presets");
    await screen.findByTestId("pr-items");
    expect(screen.queryByTestId("pr-blocked")).toBeNull();
    await store.setPresetColour("#123ABC");
    expect(val(PRESET_COLOR)).toBe("123abc");
    store.setEditing(false);
    await waitFor(() => expect((within(row(active())).getByTestId("pr-rename") as HTMLButtonElement).disabled).toBe(true));
    await store.setPresetColour("#654321");
    store.beginRename(0);
    expect(val(PRESET_COLOR)).toBe("123abc");
    expect(store.nameDialog).toBeNull();
  });

  it("ticks some or all, exports them and deletes them after one question", async () => {
    render(App);
    librarySheet.show("presets");
    await screen.findByTestId("pr-items");
    const home = active(), stored = slots().filter(Boolean);
    const [a, b] = stored.filter((n) => n !== home);
    await fireEvent.click(screen.getByTestId("pr-select"));
    const del = screen.getByTestId("pr-delete-picked") as HTMLButtonElement;
    expect(del.disabled).toBe(true);
    await fireEvent.click(within(row(a)).getByTestId("pr-check"));
    await fireEvent.click(within(row(b)).getByTestId("pr-check"));
    const out = vi.spyOn(store, "exportPresets").mockResolvedValue(null);
    await fireEvent.click(screen.getByTestId("pr-export-picked"));
    expect(new Set(out.mock.calls[0][0])).toEqual(new Set([a, b]));
    await fireEvent.click(del);
    expect(screen.getByTestId("delete-names").textContent).toContain(a);
    expect(screen.queryByTestId("delete-active-note")).toBeNull();
    await fireEvent.click(screen.getByTestId("delete-cancel"));
    expect(slots().filter(Boolean)).toEqual(stored);
    await fireEvent.click(del);
    await fireEvent.click(screen.getByTestId("delete-confirm"));
    await waitFor(() => expect(slots().filter(Boolean)).toEqual(stored.filter((n) => n !== a && n !== b)));
    expect(active()).toBe(home);
    expect(screen.getByTestId("pr-picked").textContent).toContain("0");
  });

  it("a tick stays with its preset when the presets are moved meanwhile", async () => {
    render(App);
    librarySheet.show("presets");
    await screen.findByTestId("pr-items");
    const home = active();
    const [a, b] = slots().filter((n) => n && n !== home);
    const ticked = (n: string) => (within(row(n)).getByTestId("pr-check") as HTMLInputElement).checked;
    await fireEvent.click(screen.getByTestId("pr-select"));
    await fireEvent.click(within(row(a)).getByTestId("pr-check"));
    await store.swapPreset(slots().indexOf(a), slots().indexOf(b));
    await waitFor(() => expect(ticked(a)).toBe(true));
    expect(ticked(b)).toBe(false);
    await fireEvent.click(screen.getByTestId("pr-delete-picked"));
    await fireEvent.click(screen.getByTestId("delete-confirm"));
    await waitFor(() => expect(slots()).not.toContain(a));
    expect(slots()).toContain(b);
  });

  it("Select all takes what the search shows; deleting everything keeps the loaded preset", async () => {
    render(App);
    librarySheet.show("presets");
    await screen.findByTestId("pr-items");
    const home = active(), total = slots().filter(Boolean).length;
    await fireEvent.click(screen.getByTestId("pr-select"));
    await fireEvent.input(screen.getByTestId("pr-filter"), { target: { value: home } });
    await fireEvent.click(screen.getByTestId("pr-all"));
    await fireEvent.input(screen.getByTestId("pr-filter"), { target: { value: "" } });
    expect(screen.getAllByTestId("pr-check").filter((c) => (c as HTMLInputElement).checked).length).toBeLessThan(total);
    await fireEvent.click(screen.getByTestId("pr-all"));
    expect(screen.getAllByTestId("pr-check").every((c) => (c as HTMLInputElement).checked)).toBe(true);
    await fireEvent.click(screen.getByTestId("pr-delete-picked"));
    expect(screen.getByTestId("delete-kept-note").textContent).toContain(home);
    await fireEvent.click(screen.getByTestId("delete-confirm"));
    await waitFor(() => expect(slots().filter(Boolean)).toEqual([home]));
    expect(active()).toBe(home);
  });

  it("deleting several with the loaded one among them ends on a preset that is still there; a failure stops the rest", async () => {
    const home = active(), at = slots().indexOf(home);
    const next = slots().findIndex((n, i) => i > at && !!n);
    store.beginDeleteMany([at, next]);
    expect(store.deleteDialog!.many).toHaveLength(2);
    expect(await store.confirmDelete()).toBe(true);
    expect(slots()).toContain(active());
    expect(slots()[at]).toBe("");
    // refused without editing, and nothing is asked
    store.setEditing(false);
    store.beginDeleteMany([slots().findIndex(Boolean)]);
    expect(store.deleteDialog).toBeNull();
    store.setEditing(true);
    // a preset that is no longer in its slot when the answer comes is left alone
    const before = [...slots()], slot = before.findIndex((n) => n && n !== active());
    store.deleteDialog = { slot, name: "Gone", many: [{ slot, name: "Gone" }] };
    expect(await store.confirmDelete()).toBe(false);
    expect(slots()).toEqual(before);
  });

  it("moves a preset without dragging: into an empty slot, between others, or swapped", async () => {
    render(App);
    librarySheet.show("presets");
    await screen.findByTestId("pr-items");
    const start = [...slots()], a = start.find(Boolean)!, from = start.indexOf(a), empty = start.indexOf("");
    const item = (i: number) => screen.getAllByTestId("pr-item")[i];
    await fireEvent.click(within(row(a)).getByTestId("pr-move"));
    expect(screen.getAllByTestId("pr-item")).toHaveLength(start.length);
    expect(within(item(from)).queryByTestId("pr-move-here")).toBeNull();
    await fireEvent.click(screen.getByTestId("pr-move-cancel"));
    expect(slots()).toEqual(start);
    // an empty slot takes it and nothing else shifts
    await fireEvent.click(within(row(a)).getByTestId("pr-move"));
    expect(within(item(empty)).queryByTestId("pr-swap")).toBeNull();
    await fireEvent.click(within(item(empty)).getByTestId("pr-move-here"));
    await waitFor(() => expect(slots()[empty]).toBe(a));
    expect(slots().filter((n, i) => n !== start[i])).toHaveLength(2);
    // swap back with a full slot, then move past it
    const [x, y] = slots().map((n, i) => (n ? i : -1)).filter((i) => i >= 0);
    const [nx, ny] = [slots()[x], slots()[y]];
    await fireEvent.click(within(row(nx)).getByTestId("pr-move"));
    await fireEvent.click(within(item(y)).getByTestId("pr-swap"));
    await waitFor(() => expect([slots()[x], slots()[y]]).toEqual([ny, nx]));
    const want = [...slots()];
    want.splice(y, 0, ...want.splice(x, 1));
    await fireEvent.click(within(row(ny)).getByTestId("pr-move"));
    await fireEvent.click(within(item(y)).getByTestId("pr-move-here"));
    await waitFor(() => expect(slots()).toEqual(want));
  });

  it("restoring a backup explains itself, and the snapshots can be emptied", async () => {
    render(App);
    store.library = [];
    librarySheet.showRestore();
    expect((await screen.findByTestId("ls-guide")).textContent).toContain("first empty slot");
    expect(screen.queryByTestId("ls-delete-all")).toBeNull();
    await fireEvent.click(screen.getByTestId("ls-guide-close"));
    expect(screen.queryByTestId("ls-guide")).toBeNull();
    const text = JSON.stringify(store.currentSnapshot("One"));
    await store.importPresetFiles([{ name: "a", text: async () => text }, { name: "b", text: async () => text }]);
    await screen.findByTestId("ls-guide");
    expect(store.library).toHaveLength(2);
    await fireEvent.click(screen.getByTestId("ls-delete-all"));
    expect(screen.getByTestId("ls-delete-all-ask").textContent).toContain("2");
    await fireEvent.click(screen.getByTestId("ls-delete-all-no"));
    expect(store.library).toHaveLength(2);
    await fireEvent.click(screen.getByTestId("ls-delete-all"));
    await fireEvent.click(screen.getByTestId("ls-delete-all-yes"));
    expect(store.library).toHaveLength(0);
    expect(screen.queryByTestId("ls-delete-all-ask")).toBeNull();
  });

  it("the preset list's menu offers Rename", async () => {
    render(App);
    await fireEvent.contextMenu(screen.getAllByTestId("preset-item")[0]);
    await fireEvent.click(screen.getByTestId("pmenu-rename"));
    expect(store.nameDialog?.renameOf).toBe(slots()[0]);
  });
});

describe("adding a VxAmp", () => {
  const vx = "root\\app\\vxamp";
  it("is offered by a pedal that has the block, and goes into the chain; an older pedal does not list it", async () => {
    const open = async () => { await fireEvent.click((await screen.findAllByTestId("wire-add"))[0]); await screen.findByTestId("picker-search"); return screen.getAllByTestId("picker-item").find((e) => e.textContent?.includes("VxAmp")); };
    store.setEditing(true);
    render(App);
    expect(await open()).toBeUndefined();
    await fireEvent.click(screen.getByTestId("picker-close"));
    const extra = [{ path: vx, meta: { type: "item", item_type: "block", desc: "VxAmp", value: "" } }, { path: `${vx}\\on_off`, meta: { type: "enum", desc: "Enable", options: ["ON", "OFF"], value: "OFF" } }];
    const pedal = Array.isArray(fx) ? [...fx, ...extra] : { ...(fx as object), nodes: [...(fx as { nodes: unknown[] }).nodes, ...extra] };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(pedal))));
    await store.disconnect();
    await store.connect("sim");
    store.setEditing(true);
    await fireEvent.click((await open())!);
    await waitFor(() => expect(JSON.stringify(store.tree!.get("root\\app\\router")!.value)).toContain("vxamp"));
    expect(store.selected).toBe(vx);
  });
});

describe("the lists firmware 2.5.3 added", () => {
  const LISTS = [[PNAM_AMP_LIST, "Parametric Amps", "P Amp"], [PNAM_DRIVE_LIST, "Parametric Drives", "P Drive"], [VXAMP_LIST, "VxAmp", "Vx One"]];
  /** Connect again to a pedal that has the lists. */
  const reconnect = async () => {
    const extra = LISTS.map(([path, desc, name]) => ({ path, meta: { type: "list", desc, value: [name, ""] } }));
    const pedal = Array.isArray(fx) ? [...fx, ...extra] : { ...(fx as object), nodes: [...(fx as { nodes: unknown[] }).nodes, ...extra] };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(pedal))));
    await store.disconnect();
    await store.connect("sim");
    store.setEditing(true);
  };
  it("are shown when the pedal has them, with what is on the pedal", async () => {
    render(App);
    await models.show("library");
    await screen.findByTestId("mm-kind-amp");
    expect(screen.queryByTestId("mm-kind-vxamp")).toBeNull();
    librarySheet.close();
    await reconnect();
    await models.show("library");
    for (const [kind, name] of [["pamp", "P Amp"], ["pdrive", "P Drive"], ["vxamp", "Vx One"]]) {
      await fireEvent.click(await screen.findByTestId(`mm-kind-${kind}`));
      expect(screen.getByTestId("mm-pedal-row").textContent).toContain(name);
      expect(screen.queryByTestId("mm-pedal-download")).toBeNull(); // the file format is not known
      expect(screen.getByTestId("mm-none").textContent).toContain("format is not known");
    }
    await fireEvent.click(screen.getByTestId("mm-pedal-rename"));
    await fireEvent.input(screen.getByTestId("mm-rename-input"), { target: { value: "Vx Two" } });
    await fireEvent.click(screen.getByTestId("mm-rename-go"));
    await waitFor(() => expect(val(VXAMP_LIST)).toEqual(["Vx Two", ""]));
  });
});
