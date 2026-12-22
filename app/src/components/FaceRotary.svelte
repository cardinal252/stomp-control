<script lang="ts">
  // A rotary selector for an enum on a faceplate: a pointer knob with the options printed on an arc round it
  // (optionally an LED by each). Clicking a name picks it; the knob turns like any other (drag, arrow keys) and a plain click steps on.
  // The names are a radio group, so they are the keyboard and screen-reader route; display only while editing is off.
  import { store } from "../lib/store.svelte";
  import { isEditable, type Node } from "../lib/model";
  let { node, legend, leds = false, bare = false, arc = 240, testid = "face-mode" }: {
    node: Node; legend?: string; leds?: boolean; testid?: string;
    /** Too many options to name: print a tick per position, and let the caller show the value. */
    bare?: boolean;
    /** Degrees the positions span, centred on the top (a two-way switch uses a narrow one). */
    arc?: number;
  } = $props();
  const value = $derived.by(() => { void store.rev; return String(store.tree?.get(node.path)?.value ?? node.value); });
  const opts = $derived((Array.isArray(node.meta.options) ? node.meta.options : []) as string[]);
  const live = $derived.by(() => { void store.rev; return store.editing && isEditable(node); });
  const n = $derived(opts.length);
  const at = (i: number) => (n > 1 ? -arc / 2 + (arc * i) / (n - 1) : 0);
  const cur = $derived(Math.max(0, opts.indexOf(value)));
  const pick = (m: string) => { if (m !== value && store.requireEditing(`change ${node.desc}`)) store.setValue(node.path, m); };
  // The knob turns like the others: drag up or down (one step per 24 px, 12 on a bare dial), arrow keys; a click without a drag steps on one.
  let drag: { y: number; from: number; moved: boolean } | null = null;
  function down(e: PointerEvent) {
    if (!live || e.button > 0) return;
    drag = { y: e.clientY, from: cur, moved: false };
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
  }
  function move(e: PointerEvent) {
    if (!drag) return;
    const steps = Math.round((drag.y - e.clientY) / (bare ? 12 : 24));
    if (steps) drag.moved = true;
    const to = Math.min(n - 1, Math.max(0, drag.from + steps));
    if (drag.moved) pick(opts[to]);
  }
  function up() {
    if (drag && !drag.moved && n) pick(opts[(cur + 1) % n]);
    drag = null;
  }
  function onKey(e: KeyboardEvent) {
    if (!live) return;
    const d = e.key === "ArrowUp" || e.key === "ArrowRight" ? 1 : e.key === "ArrowDown" || e.key === "ArrowLeft" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    pick(opts[Math.min(n - 1, Math.max(0, cur + d))]);
  }
</script>

<div class="vsel" data-testid={testid}>
  <span class="vsel-h">{legend ?? node.desc.toUpperCase()}</span>
  <div class="rotary" class:leds role={bare ? "group" : "radiogroup"} aria-label={node.desc}>
    {#if bare}{#each opts as m, i (m)}<i class="tick" class:on={i === cur} style="--ta:{at(i)}deg"></i>{/each}
    {:else}{#each opts as m, i (m)}
      {@const a = (at(i) * Math.PI) / 180}
      <button type="button" role="radio" class="rlab" aria-checked={value === m} disabled={!live} onclick={() => pick(m)}
        class:left={Math.sin(a) < -0.05}
        style="--x:{Math.sin(a).toFixed(3)};--y:{(-Math.cos(a)).toFixed(3)}">{#if leds}<i class="led"></i>{/if}{m.toLowerCase()}</button>
    {/each}{/if}
    <span class="rknob" class:live role="slider" tabindex={live ? 0 : -1} aria-label={node.desc} aria-valuemin={0} aria-valuemax={Math.max(0, n - 1)}
      aria-valuenow={cur} aria-valuetext={value} aria-disabled={!live} title={value.toLowerCase()} data-testid="face-rotary-knob"
      onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={() => (drag = null)} onkeydown={onKey}>
      <span class="rbody" style="--a:{at(cur)}deg"><i></i></span>
    </span>
  </div>
</div>

<style>
  .vsel { display: flex; flex-direction: column; align-items: center; gap: 5px; padding-top: 2px; color: var(--face-ink); }
  .vsel-h { font: 800 11px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: .14em; }
  /* Rotary mode selector: a pointer knob with the modes printed on an arc round it; click a name, or the knob to step on. */
  .rotary { position: relative; width: 128px; height: 92px; --r: 40px; }
  .rlab { position: absolute; left: 50%; top: 52px; padding: 1px 2px; border: 0; background: none; color: inherit; max-width: 52px;
    font: 600 9px/1.05 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: .02em; opacity: .62; cursor: pointer; white-space: normal;
    text-align: center; transform: translate(calc(-50% + 50% * var(--x) + var(--r) * var(--x)), calc(-50% + var(--r) * var(--y))); }
  .rlab[aria-checked="true"] { opacity: 1; font-weight: 800; }
  .rlab:disabled { cursor: default; }
  .rlab:focus-visible { outline: 2px solid color-mix(in srgb, var(--color-accent) 60%, transparent); outline-offset: 1px; }
  .rknob { position: absolute; left: 50%; top: 52px; width: 44px; height: 44px; margin: -22px 0 0 -22px; border-radius: 50%; }
  .rknob.live { cursor: ns-resize; touch-action: none; }
  .rknob:focus-visible { outline: 3px solid color-mix(in srgb, var(--color-accent) 60%, transparent); outline-offset: 2px; }
  .rbody { position: absolute; inset: 0; border-radius: 50%; transform: rotate(var(--a)); transition: transform .15s;
    background: repeating-conic-gradient(rgba(255,255,255,.07) 0 3deg, transparent 3deg 6deg), radial-gradient(circle at 36% 28%, var(--amp-plateHi), var(--amp-tolex) 58%, var(--amp-tolexLo));
    box-shadow: 0 5px 8px rgba(0,0,0,.55), inset 0 1px 0 rgba(255,255,255,.2), 0 0 0 1.5px var(--amp-tolexLo); }
  .rbody::before { content: ""; position: absolute; inset: 30%; border-radius: 50%; background: radial-gradient(circle at 38% 32%, var(--amp-chromeHi), var(--amp-chrome) 52%, var(--amp-chromeLo)); box-shadow: 0 1px 2px rgba(0,0,0,.6); }
  .rbody i { position: absolute; left: 50%; top: 2px; width: 3px; height: 10px; margin-left: -1.5px; border-radius: 2px; background: var(--amp-cream); }
  .tick { position: absolute; left: 50%; top: 52px; width: 2px; height: 6px; margin: -3px 0 0 -1px; border-radius: 1px; background: var(--face-ink); opacity: .6; transform: rotate(var(--ta)) translateY(calc(var(--r) * -1)); }
  .tick.on { opacity: 1; background: var(--amp-jewel); box-shadow: 0 0 5px 1px rgba(229,40,30,.6); }
  .leds .rlab { display: inline-flex; align-items: center; gap: 4px; white-space: normal; width: max-content; max-width: 62px; text-align: left; }
  .leds .rlab.left { flex-direction: row-reverse; text-align: right; }
  .led { flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--amp-tolexLo); box-shadow: inset 0 1px 1px rgba(0,0,0,.6); }
  .rlab[aria-checked="true"] .led { background: var(--amp-jewelHi); box-shadow: 0 0 6px 1px rgba(229,40,30,.6); }
</style>
