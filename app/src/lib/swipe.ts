// One-finger swipes on a touch screen: a quick, mostly straight movement. It only watches (passive listeners), so
// scrolling, taps and holds work as before; a slow movement is somebody dragging or holding something, not a swipe.
export type SwipeDirection = "left" | "right" | "up" | "down";
export interface SwipeOptions {
  /** Called once per swipe, as soon as it is clear; `from` is where the finger went down. */
  onswipe: (direction: SwipeDirection, from: { x: number; y: number }) => void;
}

const DISTANCE_PX = 40;
const MAX_MS = 600;
/** How many times further along than across. */
const STRAIGHT = 1.5;
/** Controls that a finger drags, or text it selects, keep the movement for themselves. */
const OWN = 'input, textarea, select, [role="slider"]';

/** How far in from the left edge (past the Dynamic Island on a phone on its side) a swipe counts as from the edge. */
export const EDGE_PX = 32;
export function fromLeftEdge(x: number): boolean {
  const safe = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--safe-left")) || 0;
  return x <= safe + EDGE_PX;
}

export function swipe(node: HTMLElement, options: SwipeOptions) {
  let start: { x: number; y: number; at: number } | null = null;
  const down = (e: TouchEvent) => {
    const f = e.touches[0];
    start = e.touches.length === 1 && !(e.target as Element | null)?.closest?.(OWN) ? { x: f.clientX, y: f.clientY, at: Date.now() } : null;
  };
  const move = (e: TouchEvent) => {
    if (!start) return;
    if (e.touches.length !== 1 || Date.now() - start.at > MAX_MS) { start = null; return; }
    const dx = e.touches[0].clientX - start.x, dy = e.touches[0].clientY - start.y;
    const ax = Math.abs(dx), ay = Math.abs(dy);
    if (Math.max(ax, ay) < DISTANCE_PX) return;
    const from = start;
    start = null;
    if (ax >= ay * STRAIGHT) options.onswipe(dx > 0 ? "right" : "left", from);
    else if (ay >= ax * STRAIGHT) options.onswipe(dy > 0 ? "down" : "up", from);
  };
  const end = () => (start = null);
  node.addEventListener("touchstart", down, { passive: true });
  node.addEventListener("touchmove", move, { passive: true });
  node.addEventListener("touchend", end, { passive: true });
  node.addEventListener("touchcancel", end, { passive: true });
  return {
    update(next: SwipeOptions) { options = next; },
    destroy() {
      node.removeEventListener("touchstart", down);
      node.removeEventListener("touchmove", move);
      node.removeEventListener("touchend", end);
      node.removeEventListener("touchcancel", end);
    },
  };
}
