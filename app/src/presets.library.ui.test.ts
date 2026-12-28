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

  it("the preset list's menu offers Rename", async () => {
    render(App);
    await fireEvent.contextMenu(screen.getAllByTestId("preset-item")[0]);
    await fireEvent.click(screen.getByTestId("pmenu-rename"));
    expect(store.nameDialog?.renameOf).toBe(slots()[0]);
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
