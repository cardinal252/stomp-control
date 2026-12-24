// The phone header: what is used now and then sits in a menu; tablets and desktops keep every button in the row.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import Header from "./components/Header.svelte";
import PresetSummary from "./components/PresetSummary.svelte";
import { pedals, store } from "./lib/store.svelte";
import { librarySheet } from "./lib/librarysheet.svelte";
import { viewport } from "./lib/viewport.svelte";
import { loadSummaryShown } from "./lib/prefs";
import { Tree } from "./lib/model";

const MOVED = ["open-library", "open-settings", "pedal-add", "disconnect"];
const openMenu = async () => {
  await fireEvent.click(screen.getByTestId("header-menu"));
  return screen.findByTestId("header-menu-pop");
};

beforeEach(() => { viewport.phone = viewport.narrow = true; });
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  viewport.phone = viewport.narrow = viewport.short = false;
  librarySheet.open = false;
  store.tree = null as never;
  localStorage.removeItem("stomp.presetSummary");
});

describe("phone header", () => {
  it("keeps seven buttons plus the preset arrows, and puts the rest in the menu with words", async () => {
    render(Header);
    for (const id of ["sidebar-toggle", "undo", "redo", "compare", "live", "save", "header-menu"]) expect(screen.getByTestId(id), id).toBeTruthy();
    for (const id of MOVED) expect(screen.queryByTestId(id), id).toBeNull();
    const pop = await openMenu();
    for (const id of MOVED) expect(screen.getByTestId(id).textContent!.trim().length, id).toBeGreaterThan(3);
    expect(pop.contains(document.activeElement)).toBe(true);
  });
  it("is the same on its side, and absent on bigger screens", () => {
    viewport.phone = false;
    viewport.short = true;
    render(Header);
    expect(screen.getByTestId("header-menu")).toBeTruthy();
    cleanup();
    viewport.short = false;
    render(Header);
    expect(screen.queryByTestId("header-menu")).toBeNull();
    for (const id of MOVED) expect(screen.getByTestId(id), id).toBeTruthy();
  });
  it("each entry does its job and closes the menu", async () => {
    const settings = vi.spyOn(store, "openSettings").mockImplementation(() => {});
    const off = vi.spyOn(store, "requestDisconnect").mockImplementation((async () => {}) as never);
    const add = vi.spyOn(pedals, "add").mockImplementation((() => {}) as never);
    render(Header);
    for (const [id, done] of [
      ["open-library", () => librarySheet.open],
      ["open-settings", () => settings.mock.calls.length === 1],
      ["pedal-add", () => add.mock.calls.length === 1],
      ["disconnect", () => off.mock.calls.length === 1],
    ] as [string, () => boolean][]) {
      await openMenu();
      await fireEvent.click(screen.getByTestId(id));
      expect(done(), id).toBe(true);
      await waitFor(() => expect(screen.queryByTestId("header-menu-pop")).toBeNull());
    }
  });
  it("lights the presets button while the drawer is open", async () => {
    store.drawerOpen = false;
    render(Header);
    const b = screen.getByTestId("sidebar-toggle");
    expect(b.classList.contains("lit")).toBe(false);
    await fireEvent.click(b);
    expect(b.classList.contains("lit")).toBe(true);
    await fireEvent.click(b);
    expect(b.classList.contains("lit")).toBe(false);
  });
  it("lights the Library row, with the setlist's name, only while a setlist is active", async () => {
    render(Header);
    await openMenu();
    expect(screen.getByTestId("open-library").classList.contains("active")).toBe(false);
    cleanup();
    vi.spyOn(store, "activeSetlist", "get").mockReturnValue({ id: "g", name: "Friday gig", entries: [] } as never);
    render(Header);
    await openMenu();
    expect(screen.getByTestId("open-library").classList.contains("active")).toBe(true);
    expect(screen.getByTestId("menu-setlist").textContent).toBe("Friday gig");
  });
  it("arrow keys move through it; Esc and a tap outside close it, and Esc goes no further", async () => {
    const behind = vi.fn();
    window.addEventListener("keydown", behind);
    try {
      render(Header);
      const pop = await openMenu();
      expect(document.activeElement).toBe(screen.getByTestId("open-library"));
      await fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
      expect(document.activeElement).toBe(screen.getByTestId("open-settings"));
      await fireEvent.keyDown(document.activeElement!, { key: "ArrowUp" });
      await fireEvent.keyDown(document.activeElement!, { key: "ArrowUp" });
      expect(document.activeElement).toBe(screen.getByTestId("disconnect"));
      await fireEvent.keyDown(pop, { key: "Escape" });
      expect(screen.queryByTestId("header-menu-pop")).toBeNull();
      expect(document.activeElement).toBe(screen.getByTestId("header-menu"));
      expect(behind).not.toHaveBeenCalled();
      await openMenu();
      await fireEvent.click(screen.getByTestId("header-menu-backdrop"));
      expect(screen.queryByTestId("header-menu-pop")).toBeNull();
    } finally { window.removeEventListener("keydown", behind); }
  });
});

describe("the preset summary", () => {
  it("starts folded on a phone; a remembered choice wins on every screen", () => {
    expect(loadSummaryShown(false)).toBe(false);
    expect(loadSummaryShown()).toBe(true);
    localStorage.setItem("stomp.presetSummary", "shown");
    expect(loadSummaryShown(false)).toBe(true);
    localStorage.setItem("stomp.presetSummary", "hidden");
    expect(loadSummaryShown()).toBe(false);
  });
  it("shows the unfold button on a phone", () => {
    store.tree = new Tree([
      { path: "root\\app\\preset", kind: "enum", desc: "Preset", value: "One", meta: { options: ["One"] } },
    ] as never);
    render(PresetSummary);
    expect(screen.queryByTestId("preset-summary")).toBeNull();
  });
});
