// The setlist editor's column for the other pedals: a song can choose a preset on each connected pedal.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import fx from "../../public/tree.json";
import { librarySheet } from "../lib/librarysheet.svelte";
import * as mod from "../lib/store.svelte";
import { pedals } from "../lib/store.svelte";
import LibrarySheet from "./LibrarySheet.svelte";

const first = mod.store;
const names = () => (first.tree!.get("root\\presets")!.value as string[]).filter(Boolean);
beforeEach(async () => {
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(fx))));
  await first.connect("sim");
  first.setlists = { lists: [], active: null };
  librarySheet.show("setlists");
});
afterEach(async () => {
  cleanup(); librarySheet.close();
  for (const p of [...pedals.list]) if (p !== first) await pedals.remove(p.unit);
  pedals.activate("a");
  await first.disconnect(); vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear();
});

describe("setlist songs on several pedals", () => {
  it("has no pedal column with one pedal, and one select per other connected pedal", async () => {
    const id = first.createSetlist("Gig");
    first.addToSetlist(id, names()[1]);
    render(LibrarySheet);
    expect(screen.queryByTestId("sl-rig")).toBeNull();
    cleanup();
    const b = pedals.add()!;
    await b.connect("sim");
    pedals.activate("a");
    render(LibrarySheet);
    const pick = screen.getByTestId("sl-rig") as HTMLSelectElement;
    expect(pick.value).toBe("");
    await fireEvent.change(pick, { target: { value: names()[2] } });
    expect(first.setlists.lists[0].items[0].rig?.[0].preset).toBe(names()[2]);
    // the other pedal goes away: what was chosen for it is still shown
    await pedals.remove("b");
    cleanup();
    render(LibrarySheet);
    expect(screen.queryByTestId("sl-rig")).toBeNull();
    expect(screen.getByTestId("sl-rig-offline").textContent).toContain(names()[2]);
  });
});
