// Tracks the layout tier, matching design/tokens.json breakpoints: narrow <900px, wide >=1200px.
// A phone on its side is narrow too, even when it is 900 px or wider: it has no height for the full layout.
const NARROW = "(max-width: 899px), (max-height: 500px)";
const WIDE = "(min-width: 1200px)";
const ROOMY = "(min-width: 1360px)";
const PHONE = "(max-width: 599px)";
const SHORT = "(max-height: 500px)";

class Viewport {
  narrow = $state(false);
  wide = $state(false);
  /** Room for the master cluster and level meters in the title bar (>=1360px); below that they sit in the bottom bar or are dropped. */
  roomy = $state(false);
  /** Phone width (iPhone portrait); tablets and desktops never match. */
  phone = $state(false);
  /** Little height (a phone on its side, which can be wider than `narrow`). */
  short = $state(false);
  /** Held in the hand, either way up. In CSS: `(max-width: 599px), (max-height: 500px)`. */
  get handset(): boolean { return this.phone || this.short; }
  constructor() {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const n = window.matchMedia(NARROW);
    const w = window.matchMedia(WIDE);
    this.narrow = n.matches;
    this.wide = w.matches;
    const r = window.matchMedia(ROOMY);
    this.roomy = r.matches;
    r.addEventListener?.("change", (e) => (this.roomy = e.matches));
    const p = window.matchMedia(PHONE);
    this.phone = p.matches;
    p.addEventListener?.("change", (e) => (this.phone = e.matches));
    const s = window.matchMedia(SHORT);
    this.short = s.matches;
    s.addEventListener?.("change", (e) => (this.short = e.matches));
    n.addEventListener?.("change", (e) => (this.narrow = e.matches));
    w.addEventListener?.("change", (e) => (this.wide = e.matches));
  }
}
export const viewport = new Viewport();
