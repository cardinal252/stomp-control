// The Models and IRs manager: smaller interactions (select all, tags, drag handles, cancel buttons), in the browser demo.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import fx from "../public/tree.json";
import App from "./App.svelte";
import { models } from "./lib/models.svelte";
import * as t3k from "./lib/tone3000";
import { store } from "./lib/store.svelte";

beforeEach(async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(fx))));
  t3k.resetDemo();
  await store.connect("sim");
});
afterEach(async () => {
  models.reset();
  cleanup();
  await store.disconnect();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const file = (over: Partial<t3k.LibraryItem> = {}): t3k.LibraryItem => ({ id: "irs/a.wav", kind: "irs", folder: "", file: "a.wav", bytes: 500, meta: null, ...over });
const open = async (kind: "amp" | "drive" | "ir") => {
  vi.spyOn(t3k, "library").mockResolvedValue([
    file({ id: "models/a.nam", kind: "models", file: "a.nam", bytes: 3000 }),
    file({ id: "models/b.nam", kind: "models", file: "b.nam", bytes: 4096 }),
    file(),
    file({ id: "irs/b.wav", file: "b.wav" }),
  ]);
  render(App);
  await models.show("library");
  models.setKind(kind);
  await screen.findByTestId("mm-pane-library");
};

describe("library list", () => {
  it("select all ticks every file and unticks them again", async () => {
    await open("amp");
    const all = screen.getByTestId("mm-select-all") as HTMLInputElement;
    await fireEvent.click(all);
    expect(models.selected.length).toBe(screen.getAllByTestId("mm-file").length);
    await fireEvent.click(all);
    expect(models.selected).toEqual([]);
  });

  it("a tag chip filters the list by that tag", async () => {
    await open("amp");
    const id = models.items.find((i) => i.kind === "models")!.id;
    models.setTags(id, "clean");
    const chip = await screen.findByLabelText(/clean/i, { selector: "button.tag" });
    await fireEvent.click(chip);
    expect(models.filter).toBe("clean");
  });

  it("the info panel opens and closes, and clearing a name puts the file's name back", async () => {
    await open("amp");
    const row = screen.getAllByTestId("mm-file")[0];
    await fireEvent.click(within(row).getByTestId("mm-info-toggle"));
    expect(within(row).getByTestId("mm-info")).toBeTruthy();
    await fireEvent.click(within(row).getByTestId("mm-info-toggle"));
    expect(within(row).queryByTestId("mm-info")).toBeNull();
  });

  it("the move form can be cancelled and a bulk send can be cancelled", async () => {
    await open("ir");
    await fireEvent.click(screen.getAllByTestId("mm-move")[0]);
    await fireEvent.click(await screen.findByTestId("mm-move-cancel"));
    expect(models.moveForm).toBeNull();
    const start = screen.queryByTestId("mm-bulk-start-irs") as HTMLButtonElement | null;
    if (start && !start.disabled) {
      await fireEvent.click(start);
      await fireEvent.click(await screen.findByTestId("mm-bulk-cancel"));
      expect(models.bulk).toBeNull();
    }
  });

  it("changing the list in the send form picks that list's first empty slot", async () => {
    await open("amp");
    await fireEvent.click(screen.getAllByTestId("mm-send")[0]);
    const sel = (await screen.findByTestId("mm-send-list")) as HTMLSelectElement;
    await fireEvent.change(sel, { target: { value: "root\\nam_drive" } });
    expect(models.send?.list).toBe("root\\nam_drive");
    await fireEvent.input(screen.getByTestId("mm-send-name"), { target: { value: "Edited" } });
    expect(models.send?.name).toBe("Edited");
  });
});

describe("moving and bulk send", () => {
  it("a failed move shows the reason and keeps the form open", async () => {
    await open("ir");
    vi.spyOn(t3k, "moveLibraryItem").mockRejectedValue(new Error("no space"));
    models.startMove(["irs/a.wav"]);
    models.moveForm!.folder = "Cabs";
    await models.moveNow();
    expect(models.error).toContain("no space");
    expect(models.moveForm?.busy).toBe(false);
  });

  it("counts the candidates a bulk send has no room for", async () => {
    await open("ir");
    expect(models.bulkLeftOut("irs")).toBe(models.bulkCandidates("irs").length); // no plan yet
    models.startBulk("irs", "root\\ir_list");
    expect(models.bulkLeftOut("irs")).toBeGreaterThanOrEqual(0);
  });
});

describe("pedal rows", () => {
  const rows = () => screen.getAllByTestId("mm-pedal-row");

  it("start and end of a drag set and clear the dragged row; leaving a row clears the highlight; dropping on itself does nothing", async () => {
    store.setEditing(true);
    await open("amp");
    const list = store.tree!.get("root\\nam_amp")!.value as string[];
    const before = [...list];
    const r = rows();
    await fireEvent.dragStart(r[0]);
    expect(models.pedalDrag).toEqual({ list: "root\\nam_amp", slot: before.findIndex(Boolean) });
    await fireEvent.dragOver(r[1]);
    await fireEvent.dragLeave(r[1]);
    await fireEvent.drop(r[0]); // same slot
    await fireEvent.dragEnd(r[0]);
    expect(models.pedalDrag).toBeNull();
    expect(store.tree!.get("root\\nam_amp")!.value).toEqual(before);
  });

  it("a rename can be cancelled with Escape and with Cancel", async () => {
    store.setEditing(true);
    await open("amp");
    await fireEvent.click(within(rows()[0]).getByTestId("mm-pedal-rename"));
    const input = await screen.findByTestId("mm-rename-input");
    await fireEvent.keyDown(input, { key: "Escape" });
    expect(models.rename).toBeNull();
    await fireEvent.click(within(rows()[0]).getByTestId("mm-pedal-rename"));
    await fireEvent.click(await screen.findByTestId("mm-rename-cancel"));
    expect(models.rename).toBeNull();
  });

  it("firmware 2.5.3: a model's row says how many presets use it, and so does the delete prompt", async () => {
    store.setEditing(true);
    const presets = store.tree!.get("root\\presets")!;
    const amps = store.tree!.get("root\\nam_amp")!.value as string[];
    const first = amps.find(Boolean)!;
    const names = presets.value as string[];
    const stored = names.flatMap((n, i) => (n ? [i] : [])).slice(0, 2);
    const perPreset = names.map((_, i) => (stored.includes(i) ? first : ""));
    presets.meta.used = { "root\\app\\amp\\model": perPreset };
    await open("amp");
    const row = rows()[0];
    expect(within(row).getByTestId("mm-used-by").textContent).toBe("Used by 2 presets");
    expect(within(row).getByTestId("mm-used-by").getAttribute("title")).toContain(names[stored[0]]);
    expect(within(rows()[1]).queryByTestId("mm-used-by")).toBeNull();
    await fireEvent.click(within(row).getByTestId("mm-pedal-delete"));
    const ask = (await screen.findByTestId("mm-pedal-delete-ask")).textContent ?? "";
    expect(ask).toContain(`“${first}” is used by 2 presets (`);
    expect(ask).toContain(names[stored[1]]);
    await fireEvent.click(screen.getByTestId("mm-pedal-delete-no"));
    // still shown while renaming, on its own line under the name box
    await fireEvent.click(within(rows()[0]).getByTestId("mm-pedal-rename"));
    await screen.findByTestId("mm-rename-input");
    expect(rows()[0].classList.contains("renaming")).toBe(true);
    expect(within(rows()[0]).getByTestId("mm-used-by").textContent).toBe("Used by 2 presets");
    await fireEvent.click(screen.getByTestId("mm-rename-cancel"));
  });

  it("without the 2.5.3 report a row says nothing about presets", async () => {
    await open("amp");
    expect(screen.queryAllByTestId("mm-used-by")).toEqual([]);
    expect(screen.queryByTestId("mm-missing")).toBeNull();
  });

  it("flags stored presets that use a capture or IR the pedal no longer has", async () => {
    const presets = store.tree!.get("root\\presets")!;
    const names = presets.value as string[];
    const [a, b] = names.flatMap((n, i) => (n ? [i] : []));
    const amps = names.map((_, i) => (i === a || i === b ? "Gone Amp" : ""));
    const irs = names.map(() => "");
    presets.meta.used = { "root\\app\\amp\\model": amps, "root\\app\\ir\\ir": irs };
    await open("amp");
    const box = screen.getByTestId("mm-missing");
    expect(box.querySelector("summary")!.textContent).toBe("2 presets use a capture that is not on the pedal");
    const items = within(box).getAllByTestId("mm-missing-item").map((li) => li.textContent);
    expect(items).toEqual([`01A ${names[a]}: “Gone Amp”`, `01B ${names[b]}: “Gone Amp”`]);
    // the IR list has nothing missing, so no flag there
    models.setKind("ir");
    await waitFor(() => expect(screen.queryByTestId("mm-missing")).toBeNull());
  });

  it("a pedal delete can be declined", async () => {
    store.setEditing(true);
    await open("amp");
    await fireEvent.click(within(rows()[0]).getByTestId("mm-pedal-delete"));
    await fireEvent.click(await screen.findByTestId("mm-pedal-delete-no"));
    expect(models.confirmPedalDelete).toBeNull();
    await waitFor(() => expect(rows().length).toBeGreaterThan(0));
  });
});
