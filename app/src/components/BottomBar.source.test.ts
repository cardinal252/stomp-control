import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { store } from "../lib/store.svelte";
import { viewport } from "../lib/viewport.svelte";
import BottomBar from "./BottomBar.svelte";

afterEach(() => { cleanup(); vi.restoreAllMocks(); store.looked = { found: [], checked: false, bluetooth: false }; store.supportedSources = ["usb", "ble", "wifi"]; });

const as = (src: string | null) => vi.spyOn(store, "source", "get").mockReturnValue(src as never);

describe("BottomBar transport controls", () => {
  for (const src of ["usb", "ble", "wifi"]) {
    it(`marks ${src} as in use: icon only on screen, the state in its accessible name`, () => {
      as(src);
      render(BottomBar);
      expect(screen.getByTestId("conn-icon").getAttribute("data-source")).toBe(src);
      const b = screen.getByTestId(`transport-${src}`);
      expect(b.getAttribute("data-state")).toBe("active");
      expect(b.getAttribute("aria-label")).toMatch(/in use/);
      expect((b as HTMLButtonElement).disabled).toBe(true);
      expect(b.textContent?.trim()).toBe(""); // no wording beside the icon
      expect(b.querySelector("svg")).not.toBeNull();
      expect(b.className).toMatch(/\bactive\b/); // the in-use one is drawn as a solid disc
    });
  }
  it("the Tuner is an icon button with an accessible name, like the edit lock", () => {
    as("usb");
    render(BottomBar);
    const t = screen.getByTestId("tuner");
    expect(t.getAttribute("aria-label")).toBe("Tuner");
    expect(t.textContent?.trim()).toBe("");
    expect(t.querySelector("svg")).not.toBeNull();
  });
  it("shows none without a connection", () => {
    as(null);
    render(BottomBar);
    expect(screen.queryByTestId("conn-icon")).toBeNull();
  });
  it("shows USB as available without touching the active Wi-Fi control", () => {
    as("wifi");
    store.looked = { found: [{ source: "usb", name: "StompStation PRO", address: "/dev/cu.x" }], checked: true, bluetooth: false };
    render(BottomBar);
    expect(screen.getByTestId("transport-usb").getAttribute("data-state")).toBe("available");
    expect(screen.getByTestId("transport-wifi").getAttribute("data-state")).toBe("active");
    expect((screen.getByTestId("transport-usb") as HTMLButtonElement).disabled).toBe(false);
  });
  it("says a missing USB data connection may be a power-only cable, and an unsupported one is not clickable", () => {
    as("wifi");
    store.supportedSources = ["wifi", "ble"];
    store.looked = { found: [], checked: true, bluetooth: true };
    render(BottomBar);
    expect(screen.getByTestId("transport-usb").getAttribute("data-state")).toBe("unsupported");
    store.supportedSources = ["usb", "wifi", "ble"];
  });
  it("explains an unplugged or charge-only USB cable", () => {
    as("wifi");
    store.looked = { found: [], checked: true, bluetooth: true };
    render(BottomBar);
    const b = screen.getByTestId("transport-usb");
    expect(b.getAttribute("data-state")).toBe("unavailable");
    expect(b.getAttribute("title")).toMatch(/charge-only/);
    expect((b as HTMLButtonElement).disabled).toBe(true);
  });
  it("switches only on a click", async () => {
    as("wifi");
    store.looked = { found: [{ source: "usb", name: "n", address: "/dev/cu.x" }], checked: true, bluetooth: false };
    const sw = vi.spyOn(store, "switchTo").mockResolvedValue();
    render(BottomBar);
    expect(sw).not.toHaveBeenCalled();
    screen.getByTestId("transport-usb").click();
    expect(sw).toHaveBeenCalledWith("usb");
  });
});

describe("BottomBar on small screens", () => {
  afterEach(() => { viewport.narrow = false; viewport.short = false; viewport.phone = false; store.selected = null; localStorage.removeItem("stomp.bottomBar"); });
  it("has no shrink button on a roomier screen, even when it was left small", () => {
    localStorage.setItem("stomp.bottomBar", "small");
    as("usb");
    render(BottomBar);
    expect(screen.queryByTestId("bar-size")).toBeNull();
    expect(screen.getByTestId("transport-wifi")).toBeTruthy();
  });
  {
    it("shrinks to one row and back on a narrow screen, and remembers it", async () => {
      viewport.narrow = true;
      as("usb");
      const { unmount } = render(BottomBar);
      const btn = () => screen.getByTestId("bar-size");
      expect(btn().getAttribute("aria-expanded")).toBe("true");
      await fireEvent.click(btn());
      expect(btn().getAttribute("aria-expanded")).toBe("false");
      expect(btn().getAttribute("aria-label")).toBe("Show the full bar");
      expect(screen.queryByTestId("transport-wifi")).toBeNull(); // only the one in use stays
      for (const id of ["transport-usb", "tuner", "edit-toggle"]) expect(screen.getByTestId(id), id).toBeTruthy();
      unmount();
      render(BottomBar);
      expect(btn().getAttribute("aria-expanded")).toBe("false");
      await fireEvent.click(btn());
      expect(screen.getByTestId("transport-wifi")).toBeTruthy();
    });
  }
  for (const [what, set] of [
    ["on a phone on its side", () => { viewport.short = true; }],
    ["on a phone while a block is edited", () => { viewport.narrow = viewport.phone = true; store.selected = "root\\app\\gate"; }],
  ] as const) {
    it(`starts as one row ${what}; opening it there is not remembered`, async () => {
      set();
      as("usb");
      const { unmount } = render(BottomBar);
      const btn = () => screen.getByTestId("bar-size");
      expect(btn().getAttribute("aria-expanded")).toBe("false");
      await fireEvent.click(btn());
      expect(btn().getAttribute("aria-expanded")).toBe("true");
      expect(localStorage.getItem("stomp.bottomBar")).toBeNull();
      unmount();
      render(BottomBar);
      expect(btn().getAttribute("aria-expanded")).toBe("false");
    });
  }
});
