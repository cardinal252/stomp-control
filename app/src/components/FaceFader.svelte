<script lang="ts">
  // One band of a graphic EQ on a faceplate: a vertical fader. Drag the cap or the slot, arrow keys, Home/End;
  // display only while editing is off.
  import { store } from "../lib/store.svelte";
  import ValueEdit from "./ValueEdit.svelte";
  import { LongPress } from "../lib/longpress";
  import { formatFloat, isEditable, sliderPos, valueFromPos, type Node } from "../lib/model";
  let { node, legend, look = "chrome", lit = false }: {
    node: Node; legend: string;
    /** chrome: grey rail and chrome cap, legend below. dark: a black slot with a lamp in the cap, scale dashes, legend on top. */
    look?: "chrome" | "dark"; lit?: boolean;
  } = $props();
  const pos = $derived.by(() => { void store.rev; return sliderPos(node); });
  const text = $derived.by(() => { void store.rev; return formatFloat(node); });
  const short = $derived(text.replace(/\s*dB$/i, ""));
  const live = $derived(store.editing && isEditable(node));
  const set = (p: number) => store.setValue(node.path, valueFromPos(node, Math.min(1, Math.max(0, p))));
  let slot: HTMLElement | undefined = $state();
  let dragging = false;
  // As on the plain fader, a tap moves the cap on release, so a hold (which opens the typing box) does not.
  const press = new LongPress(() => { dragging = false; reveal(); }, (e) => fromPointer(e));
  const fromPointer = (e: PointerEvent) => {
    const r = slot!.getBoundingClientRect();
    if (r.height > 0) set(1 - (e.clientY - r.top) / r.height);
  };
  function down(e: PointerEvent) {
    if (!live || e.button > 0) return;
    dragging = true;
    press.start(e);
    try { (e.currentTarget as Element).setPointerCapture?.(e.pointerId); } catch { /* best-effort pointer capture; jsdom throws when no active pointer */ }
  }
  const move = (e: PointerEvent) => { if (dragging && press.dragging) fromPointer(e); };
  const up = () => { dragging = false; };
  // No value on the plate: double-click, right-click or press and hold (or Enter) opens the typing box while editing, else shows the value for a moment.
  let peek = $state<"edit" | "show" | null>(null);
  let peekTimer: ReturnType<typeof setTimeout> | undefined;
  function reveal(e?: Event) {
    e?.preventDefault();
    clearTimeout(peekTimer);
    if (live) { peek = "edit"; return; }
    peek = "show";
    peekTimer = setTimeout(() => (peek = null), 2500);
  }
  function onKey(e: KeyboardEvent) {
    if (e.key === "Enter") { reveal(e); return; }
    if (!live) return;
    const step = e.shiftKey ? 0.1 : 0.02;
    const map: Record<string, number | undefined> = { ArrowUp: pos + step, ArrowRight: pos + step, ArrowDown: pos - step, ArrowLeft: pos - step, PageUp: pos + 0.1, PageDown: pos - 0.1, Home: 0, End: 1 };
    const next = map[e.key];
    if (next !== undefined) { e.preventDefault(); set(next); }
  }
</script>

<div class="fader {look}" class:lit>
  {#if peek}
    <span class="val">
      {#if peek === "edit"}<ValueEdit {node} label={node.desc} testid="face-fader-value" text={short} autostart onclose={() => (peek = null)} />{:else}<span data-testid="face-fader-peek">{text}</span>{/if}
    </span>
  {/if}
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div class="slot" bind:this={slot} role="slider" tabindex={live ? 0 : -1} aria-label={node.desc} aria-orientation="vertical" aria-valuemin={0} aria-valuemax={1}
    aria-valuenow={Number(pos.toFixed(3))} aria-valuetext={text} aria-disabled={!live} data-testid="face-fader" style="--p:{pos}"
    title={text} oncontextmenu={(e) => { if (!press.menu(e)) reveal(e); }} ondblclick={reveal}
    onkeydown={onKey} onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up}>
    <i class="rail"></i><i class="mid"></i><i class="cap"></i>
  </div>
  <span class="legend">{legend}</span>
</div>

<style>
  .fader { position: relative; display: flex; flex-direction: column; align-items: center; gap: 6px; width: 38px; }
  .val { position: absolute; z-index: 3; left: 50%; top: 50%; transform: translate(-50%, -50%); white-space: nowrap; padding: 3px 7px; border-radius: 8px; background: rgba(0,0,0,.8); color: var(--amp-cream); font: 600 10px/1 ui-monospace, Menlo, monospace; font-variant-numeric: tabular-nums; }
  .legend { font: 700 9px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: .06em; }
  .slot { position: relative; width: 38px; height: 150px; cursor: ns-resize; touch-action: none; -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
  .slot[aria-disabled="true"] { cursor: default; }
  .slot:focus-visible { outline: 3px solid color-mix(in srgb, var(--color-accent) 60%, transparent); outline-offset: 2px; border-radius: 4px; }
  .rail { position: absolute; left: 50%; top: 0; bottom: 0; width: 6px; margin-left: -3px; border-radius: 3px; background: linear-gradient(90deg, rgba(0,0,0,.7), rgba(0,0,0,.4)); box-shadow: 0 1px 0 rgba(255,255,255,.25); }
  .mid { position: absolute; left: 4px; right: 4px; top: 50%; height: 1px; background: currentColor; opacity: .45; }
  .cap { position: absolute; left: 50%; width: 30px; height: 18px; margin: -9px 0 0 -15px; top: calc((1 - var(--p)) * 100%); border-radius: 3px;
    background: linear-gradient(180deg, var(--amp-chromeHi), var(--amp-chrome) 50%, var(--amp-chromeLo)); box-shadow: 0 2px 3px rgba(0,0,0,.55), inset 0 0 0 1px rgba(0,0,0,.3); }
  /* dark look: legend on top, a black slot, dashes at +12/+6/0/-6/-12, a dark cap whose lamp glows while the block is on */
  .fader.dark .legend { order: -1; }
  .fader.dark { width: 40px; }
  .fader.dark .slot { background: linear-gradient(currentColor, currentColor) 0 0/100% 1px no-repeat, linear-gradient(currentColor, currentColor) 0 25%/100% 1px no-repeat, linear-gradient(currentColor, currentColor) 0 50%/100% 1px no-repeat, linear-gradient(currentColor, currentColor) 0 75%/100% 1px no-repeat, linear-gradient(currentColor, currentColor) 0 100%/100% 1px no-repeat; }
  .fader.dark .rail { width: 12px; margin-left: -6px; top: -6px; bottom: -6px; border-radius: 2px; background: var(--amp-tolexLo); box-shadow: inset 0 2px 4px #000, 0 1px 0 rgba(255,255,255,.3); }
  .fader.dark .mid { display: none; }
  .fader.dark .cap { width: 14px; height: 22px; margin: -11px 0 0 -7px; border-radius: 2px; background: linear-gradient(90deg, var(--amp-tolex), var(--amp-plateHi) 50%, var(--amp-tolex)); box-shadow: 0 2px 3px rgba(0,0,0,.6), inset 0 0 0 1px rgba(0,0,0,.5); }
  .fader.dark .cap::after { left: 4px; right: 4px; height: 8px; margin-top: -4px; border-radius: 1px; background: var(--amp-cream); opacity: .35; }
  .fader.dark.lit .cap::after { opacity: 1; box-shadow: 0 0 6px 1px color-mix(in srgb, var(--amp-cream) 80%, transparent); }
  .cap::after { content: ""; position: absolute; left: 3px; right: 3px; top: 50%; height: 2px; margin-top: -1px; background: #111; opacity: .75; }
</style>
