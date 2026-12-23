<script lang="ts">
  import { store } from "../lib/store.svelte";
  import { formatFloat, isEditable, sliderPos, valueFromPos, type Node } from "../lib/model";
  import { LongPress } from "../lib/longpress";
  let { node, tone = "accent", label, onhold }: { node: Node; tone?: "accent" | "neutral"; label?: string;
    /** Pressed and held without a drag: open the value beside the slider for typing. */
    onhold?: () => void } = $props();
  const pos = $derived.by(() => { void store.rev; return sliderPos(node); });
  const text = $derived.by(() => { void store.rev; return formatFloat(node); });
  const live = $derived(store.editing && isEditable(node));
  let el: HTMLInputElement;
  const send = (p: number) => store.setValue(node.path, valueFromPos(node, p));
  const undraw = () => { el.value = String(pos); };
  // The browser moves the thumb to the pointer as soon as it is pressed. That move is kept back until the press is a
  // tap or a drag, so a hold leaves the value alone.
  let early: number | null = null;
  const press = new LongPress(() => { early = null; undraw(); onhold?.(); }, () => { if (early !== null) send(early); early = null; });
  function onInput() {
    if (press.pending) early = Number(el.value);
    else if (press.held) undraw();
    else send(Number(el.value));
  }
  function down(e: PointerEvent) { early = null; if (live && onhold) press.start(e); }
</script>

<input bind:this={el} class="slider" class:neutral={tone === "neutral"} type="range" min="0" max="1" step="0.005" value={pos}
  style:--pct="{pos * 100}%" disabled={!live} oninput={onInput} onpointerdown={down} onpointercancel={undraw} oncontextmenu={(e) => press.menu(e)}
  aria-label={label ?? node.desc} aria-valuetext={text} data-testid="slider" />

<style>
  .slider { -webkit-appearance: none; appearance: none; width: 100%; height: var(--size-touch); margin: 0; background: transparent; --on: var(--color-accent); }
  .slider.neutral { --on: var(--color-text-secondary); }
  .slider::-webkit-slider-runnable-track { height: 4px; border-radius: 2px; background: linear-gradient(to right, var(--on) var(--pct), var(--color-track) var(--pct)); }
  .slider::-moz-range-track { height: 4px; border-radius: 2px; background: var(--color-track); }
  .slider::-moz-range-progress { height: 4px; border-radius: 2px; background: var(--on); }
  .slider::-webkit-slider-thumb { -webkit-appearance: none; width: 28px; height: 28px; margin-top: -12px; border-radius: 50%; background: var(--color-white); border: 0; box-shadow: 0 1px 4px rgba(0, 0, 0, 0.45); }
  .slider::-moz-range-thumb { width: 28px; height: 28px; border-radius: 50%; background: var(--color-white); border: 0; box-shadow: 0 1px 4px rgba(0, 0, 0, 0.45); }
  .slider:disabled { opacity: 1; }
</style>
