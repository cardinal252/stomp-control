// A press held still on a control opens its typing box. The press is told apart from a drag here, so every control
// (dial, fader, slider, faceplate knob, the value itself) behaves the same: nothing moves until the pointer has
// travelled past a small dead zone, so a hold never changes the value on its way to the box.

export const HOLD_MS = 500;
const SLOP_PX = { mouse: 3, touch: 7 };

const presses = new Set<LongPress>();
let waiting: (() => void)[] = [];
/** The release that ends a hold must not turn into a click on what is underneath (it would take the box's focus). */
let swallow = false;

/**
 * Run `fn` once no press is in progress: now, or inside the release event. iOS shows the on-screen keyboard only for
 * a focus made during a user gesture, which the release is and the hold's timer is not.
 */
export function afterPress(fn: () => void) {
  if (presses.size) waiting.push(fn); else fn();
}

type State = "idle" | "pending" | "drag" | "held";

export class LongPress {
  #state: State = "idle";
  #timer: ReturnType<typeof setTimeout> | undefined;
  #from: PointerEvent | null = null;
  #open: () => void;
  #tap: ((from: PointerEvent) => void) | undefined;
  /** `open` runs when the press has been held; `tap` when it was let go without a hold or a drag, with the event that started it. */
  constructor(open: () => void, tap?: (from: PointerEvent) => void) { this.#open = open; this.#tap = tap; }

  /** The pointer has moved far enough to be a drag. */
  get dragging() { return this.#state === "drag"; }
  /** Down and still: neither a drag nor a hold yet. */
  get pending() { return this.#state === "pending"; }
  /** The box has opened and the pointer is still down. */
  get held() { return this.#state === "held"; }

  start(e: PointerEvent) {
    if (e.button > 0) return;
    clearTimeout(this.#timer);
    this.#from = e;
    presses.add(this);
    this.#state = e.ctrlKey ? "drag" : "pending"; // Ctrl+click is a right-click on a Mac: never a hold
    if (e.ctrlKey) return;
    this.#timer = setTimeout(() => this.#hold(), HOLD_MS);
  }
  /** Some systems report a touch hold as a context menu: treat that as the hold. False for a real right-click. */
  menu(e: Event): boolean {
    if (this.#state === "idle" || this.#state === "drag") return false;
    e.preventDefault();
    e.stopPropagation();
    if (this.#state === "pending") this.#hold();
    return true;
  }
  #hold() {
    clearTimeout(this.#timer);
    this.#state = "held";
    swallow = true;
    this.#open();
  }
  track(e: PointerEvent) {
    const from = this.#from;
    if (this.#state !== "pending" || !from || e.pointerId !== from.pointerId) return;
    const slop = from.pointerType === "touch" ? SLOP_PX.touch : SLOP_PX.mouse;
    if (Math.hypot(e.clientX - from.clientX, e.clientY - from.clientY) <= slop) return;
    clearTimeout(this.#timer);
    this.#state = "drag";
  }
  release(e: PointerEvent, cancelled: boolean) {
    const from = this.#from;
    if (!from || e.pointerId !== from.pointerId) return;
    const tapped = this.#state === "pending" && !cancelled;
    this.abandon();
    if (tapped) this.#tap?.(from);
  }
  /** Forget the press without a tap or a hold. */
  abandon() {
    clearTimeout(this.#timer);
    this.#state = "idle";
    this.#from = null;
    presses.delete(this);
  }
}

if (typeof window !== "undefined") {
  const flush = () => {
    if (presses.size) return;
    const run = waiting;
    waiting = [];
    run.forEach((fn) => fn());
  };
  const end = (cancelled: boolean) => (e: PointerEvent) => {
    for (const p of [...presses]) p.release(e, cancelled);
    flush();
  };
  // On the window and before the controls' own handlers, so a release outside the control still ends the press.
  window.addEventListener("pointerdown", (e) => {
    swallow = false;
    // A first finger (or the mouse) going down means nothing else is: a press still listed never had its end reported
    // (its control went away under the finger), and would hold back every typing box from here on.
    if (e.isPrimary) { for (const p of [...presses]) p.abandon(); flush(); }
  }, true);
  window.addEventListener("pointermove", (e) => presses.forEach((p) => p.track(e)), true);
  window.addEventListener("pointerup", end(false), true);
  window.addEventListener("pointercancel", end(true), true);
  window.addEventListener("touchend", (e) => { if (swallow && e.cancelable) e.preventDefault(); swallow = false; }, { capture: true, passive: false });
}
