// Test helper: put the pedal list back to just `first` on screen, whatever a test added or removed.
import { pedals, type AppStore } from "./store.svelte";

export async function resetPedals(first: AppStore) {
  if (!pedals.list.includes(first)) pedals.list = [first, ...pedals.list].sort((x, y) => x.unit.localeCompare(y.unit));
  pedals.activate(first.unit);
  for (const p of [...pedals.list]) if (p !== first) { p.dirty = false; await pedals.remove(p.unit); }
}
