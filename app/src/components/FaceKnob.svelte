<script lang="ts">
  // One drawn control on a faceplate: a knob, or (look "treadle") the wah pedal. Same behaviour as Dial:
  // drag up or down, arrow keys, Home/End; display only while editing is off.
  import { store } from "../lib/store.svelte";
  import ValueEdit from "./ValueEdit.svelte";
  import { LongPress } from "../lib/longpress";
  import { formatFloat, isEditable, sliderPos, valueFromPos, type Node } from "../lib/model";
  type Look = "gold" | "gloss" | "dome" | "pedal" | "knurl" | "fluted" | "white" | "boss" | "treadle";
  let { node, legend, look, nums = "none", wrap = 88, body = 60, ends, under = false, labels }: {
    node: Node; legend: string; look: Look; nums?: "all" | "ends" | "ten" | "none"; wrap?: number; body?: number;
    /** Labels printed at the two ends of the travel; `under` prints the legend below the knob. */
    ends?: [string, string]; under?: boolean;
    /** Labels printed round the knob at given values. */
    labels?: { value: number; text: string }[];
  } = $props();
  const markAt = $derived((labels ?? []).map((m) => ({ t: m.text, a: -135 + 270 * sliderPos({ ...node, value: m.value } as Node) })));
  const pos = $derived.by(() => { void store.rev; return sliderPos(node); });
  const text = $derived.by(() => { void store.rev; return formatFloat(node); });
  const live = $derived(store.editing && isEditable(node));
  const angle = $derived(Math.round(-135 + 270 * pos));
  const set = (p: number) => store.setValue(node.path, valueFromPos(node, Math.min(1, Math.max(0, p))));
  let drag: { y: number; p: number } | null = null;
  const press = new LongPress(() => { drag = null; reveal(); });

  function onKey(e: KeyboardEvent) {
    if (!live) return;
    const step = e.shiftKey ? 0.1 : 0.01;
    const map: Record<string, number | undefined> = { ArrowRight: pos + step, ArrowUp: pos + step, ArrowLeft: pos - step, ArrowDown: pos - step, PageUp: pos + 0.1, PageDown: pos - 0.1, Home: 0, End: 1 };
    const next = map[e.key];
    if (next !== undefined) { e.preventDefault(); set(next); }
  }
  function down(e: PointerEvent) {
    if (!live || e.button > 0) return;
    drag = { y: e.clientY, p: pos };
    press.start(e);
    try { (e.currentTarget as Element).setPointerCapture?.(e.pointerId); } catch { /* best-effort pointer capture; jsdom throws when no active pointer */ }
  }
  function move(e: PointerEvent) { if (drag && press.dragging) set(drag.p + (drag.y - e.clientY) / (look === "treadle" ? 120 : 160)); }
  const up = () => { drag = null; };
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

  const R = $derived(body / 2 + 7);
  const marks = $derived(Array.from({ length: 11 }, (_, j) => ({ a: -135 + 27 * j, long: j % 5 === 0 })));
  const numbers = $derived.by(() => {
    if (nums === "none") return [];
    const idx = nums === "all" ? [...Array(11).keys()] : nums === "ends" ? [0, 5, 10] : [...Array(10).keys()];
    return idx.map((j) => ({ t: nums === "ten" ? String(j + 1) : String(j), a: nums === "ten" ? -135 + (270 * j) / 9 : -135 + 27 * j }));
  });
</script>

<div class="col" class:treadle={look === "treadle"} class:under>
  {#if look !== "treadle"}<span class="legend">{legend}</span>{/if}
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div class="ctl {look}" role="slider" tabindex={live ? 0 : -1} aria-label={node.desc} aria-valuemin={0} aria-valuemax={1}
    aria-valuenow={Number(pos.toFixed(3))} aria-valuetext={text} aria-disabled={!live} data-testid={look === "treadle" ? "face-treadle" : "face-knob"}
    style="--wrap:{wrap}px;--body:{body}px;--r:{R}px;--a:{angle}deg;--p:{pos}"
    title={text} oncontextmenu={(e) => { if (!press.menu(e)) reveal(e); }} ondblclick={reveal}
    onkeydown={(e) => { if (e.key === "Enter") reveal(e); else onKey(e); }} onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up}>
    {#if look === "treadle"}
      <span class="pos">{legend}</span>
    {:else}
      {#if ends}<span class="end l">{ends[0]}</span><span class="end r">{ends[1]}</span>{/if}
      {#if look !== "knurl" && look !== "fluted" && look !== "white" && look !== "boss"}{#each marks as m}<i class="mark" class:long={m.long} style="transform:rotate({m.a}deg)"></i>{/each}{/if}
      {#each numbers as n}<span class="num" style="--na:{n.a}deg">{n.t}</span>{/each}
      {#each markAt as n}<span class="num mk" style="--na:{n.a}deg">{n.t}</span>{/each}
      <div class="knob"><div class="cap"></div><i class="ptr"></i></div>
    {/if}
  </div>
  {#if peek === "edit" || (look !== "treadle" && peek)}
    <span class="val" class:edit={peek === "edit"}>
      {#if peek === "edit"}<ValueEdit {node} label={node.desc} testid="face-knob-value" {text} autostart onclose={() => (peek = null)} />{:else}<span data-testid="face-knob-peek">{text}</span>{/if}
    </span>
  {/if}
</div>

<style>
  .col { position: relative; display: flex; flex-direction: column; align-items: center; gap: 2px; }
  .col.treadle { align-self: stretch; flex: 1; }
  .legend { font: 800 11px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: 0.14em; color: var(--face-ink); white-space: nowrap; }
  .ctl { position: relative; width: var(--wrap); height: var(--wrap); border-radius: 50%; touch-action: none; cursor: ns-resize; -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
  .ctl[aria-disabled="true"] { cursor: default; }
  .ctl:focus-visible { outline: 3px solid color-mix(in srgb, var(--color-accent) 60%, transparent); outline-offset: 2px; }
  .mark { position: absolute; left: 50%; top: 50%; width: 2px; height: 4px; margin: calc(var(--r) * -1) 0 0 -1px; transform-origin: 1px var(--r); background: var(--face-ink); border-radius: 1px; }
  .mark.long { height: 7px; }
  .num { position: absolute; left: 50%; top: 50%; width: 16px; height: 12px; margin: -6px 0 0 -8px; display: grid; place-items: center; font: 700 9px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; color: var(--face-ink);
    transform: rotate(var(--na)) translateY(calc(var(--r) * -1 - 7px)) rotate(calc(var(--na) * -1)); }
  .knob { position: absolute; left: calc(50% - var(--body) / 2); top: calc(50% - var(--body) / 2); width: var(--body); height: var(--body); border-radius: 50%; transform: rotate(var(--a));
    background: repeating-conic-gradient(rgba(255,255,255,.07) 0 3deg, transparent 3deg 6deg), radial-gradient(circle at 36% 28%, var(--amp-plateHi), var(--amp-tolex) 58%, var(--amp-tolexLo));
    box-shadow: 0 6px 10px rgba(0,0,0,.55), inset 0 1px 0 rgba(255,255,255,.2), 0 0 0 1.5px var(--amp-tolexLo); }
  .cap { position: absolute; border-radius: 50%; inset: calc(var(--body) * .3); background: radial-gradient(circle at 38% 32%, var(--amp-chromeHi), var(--amp-chrome) 52%, var(--amp-chromeLo)); box-shadow: 0 1px 2px rgba(0,0,0,.6); }
  .ptr { position: absolute; left: 50%; top: 3px; width: 3px; height: calc(var(--body) * .2); margin-left: -1.5px; border-radius: 2px; background: var(--amp-cream); box-shadow: 0 0 0 .5px rgba(0,0,0,.5); }
  /* British: black knob with a gold cap; Cali: glossy black with a long pointer; American and pedals: black skirt, chrome dome. */
  .ctl.gold .cap { inset: calc(var(--body) * .23); background: radial-gradient(circle at 36% 30%, var(--amp-goldHi), var(--amp-gold) 55%, var(--amp-goldLo)); }
  .ctl.gold .ptr { top: 5px; height: calc(var(--body) * .27); }
  .ctl.gloss .knob { background: radial-gradient(circle at 36% 26%, var(--amp-plateHi), var(--amp-tolex) 58%, var(--amp-tolexLo)); }
  .ctl.gloss .cap { inset: calc(var(--body) * .15); background: radial-gradient(circle at 40% 32%, var(--amp-tolexHi), var(--amp-tolexLo)); box-shadow: inset 0 0 0 1px rgba(255,255,255,.12); }
  .ctl.gloss .ptr { top: 4px; height: calc(var(--body) * .37); }
  .val { position: absolute; z-index: 3; left: 50%; top: 50%; transform: translate(-50%, -50%); white-space: nowrap; margin-top: 0; padding: 3px 9px; border-radius: 9px; background: rgba(0,0,0,.78); color: var(--amp-cream); font: 600 11px/1 ui-monospace, Menlo, monospace; font-variant-numeric: tabular-nums; box-shadow: inset 0 1px 2px rgba(0,0,0,.8); }
  /* Knurl: a ribbed black knob with a white line and no cap, no tick marks; legend below on request. */
  .ctl.knurl .knob { background: repeating-conic-gradient(rgba(255,255,255,.13) 0 4deg, rgba(0,0,0,.25) 4deg 8deg), radial-gradient(circle at 40% 30%, var(--amp-plateHi), var(--amp-tolex) 60%, var(--amp-tolexLo)); }
  .ctl.knurl .knob::after { content: ""; position: absolute; inset: 14%; border-radius: 50%; background: radial-gradient(circle at 40% 30%, var(--amp-plateHi), var(--amp-tolexLo)); box-shadow: inset 0 1px 0 rgba(255,255,255,.15); }
  .ctl.knurl .cap { display: none; }
  .ctl.knurl .ptr { z-index: 1; top: 16%; width: 4px; margin-left: -2px; height: calc(var(--body) * .3); background: var(--amp-cream); box-shadow: none; }
  /* Fluted: a glossy black knob with scalloped ridges and a white line, no cap or tick marks. */
  .ctl.fluted .knob { background: repeating-conic-gradient(from -22.5deg, rgba(255,255,255,.1) 0 5deg, rgba(0,0,0,.22) 12deg 33deg, rgba(255,255,255,.1) 40deg 45deg), radial-gradient(circle at 40% 28%, var(--amp-plateHi), var(--amp-tolex) 55%, var(--amp-tolexLo)); box-shadow: 0 8px 12px rgba(0,0,0,.55), inset 0 2px 1px rgba(255,255,255,.18); }
  .ctl.fluted .knob::after { content: ""; position: absolute; inset: 22%; border-radius: 50%; background: radial-gradient(circle at 42% 30%, var(--amp-plateHi), var(--amp-tolexLo) 75%); box-shadow: 0 0 0 1px rgba(0,0,0,.5), inset 0 1px 0 rgba(255,255,255,.2); }
  .ctl.fluted .cap { display: none; }
  .ctl.fluted .ptr { z-index: 1; top: 4%; width: 5px; margin-left: -2.5px; height: calc(var(--body) * .38); background: var(--amp-cream); box-shadow: none; }
  .num.mk { width: 40px; margin-left: -20px; white-space: nowrap; transform: rotate(var(--na)) translateY(calc(var(--r) * -1 - 10px)) rotate(calc(var(--na) * -1)); }
  /* White: a cream ribbed knob with a black line, no cap or tick marks (studio compressors). */
  .ctl.white .knob { background: repeating-conic-gradient(rgba(0,0,0,.08) 0 3deg, transparent 3deg 6deg), radial-gradient(circle at 40% 30%, var(--color-white), var(--amp-cream) 55%, var(--amp-chrome)); box-shadow: 0 6px 10px rgba(0,0,0,.55), inset 0 -2px 3px rgba(0,0,0,.18); }
  .ctl.white .knob::after { content: ""; position: absolute; inset: 12%; border-radius: 50%; background: radial-gradient(circle at 42% 30%, var(--color-white), var(--amp-cream) 70%); box-shadow: inset 0 1px 1px rgba(255,255,255,.8), 0 0 0 1px rgba(0,0,0,.08); }
  .ctl.white .cap { display: none; }
  .ctl.white .ptr { z-index: 1; top: 6%; width: 3.5px; margin-left: -1.75px; height: calc(var(--body) * .34); background: var(--amp-tolexLo); box-shadow: none; }
  /* Boss: a chunky white knob seen a little from above: a finely knurled skirt whose shadow falls below,
     a flat bright top set slightly high, and a black line from the centre to the edge (compact pedals). */
  .ctl.boss .knob { transform: none; background: repeating-conic-gradient(rgba(0,0,0,.16) 0 2deg, rgba(255,255,255,.5) 2deg 4deg), radial-gradient(circle at 50% 40%, var(--color-white), var(--amp-cream) 60%, var(--amp-chrome));
    box-shadow: 0 5px 0 -1px var(--amp-chromeLo), 0 9px 10px rgba(0,0,0,.6), inset 0 -3px 4px rgba(0,0,0,.25); }
  .ctl.boss .knob::after { content: ""; position: absolute; inset: 9% 9% 13%; border-radius: 50%; background: radial-gradient(circle at 45% 35%, var(--color-white) 55%, var(--amp-cream)); box-shadow: 0 1px 1px rgba(0,0,0,.25), inset 0 -1px 2px rgba(0,0,0,.12); }
  .ctl.boss .cap { display: block; z-index: 2; inset: 9% 9% 13%; background: none; box-shadow: none; transform: rotate(var(--a)); }
  .ctl.boss .ptr { display: none; }
  .ctl.boss .cap::before { content: ""; position: absolute; left: 50%; top: 2%; width: 3px; height: 48%; margin-left: -1.5px; border-radius: 1px; background: var(--amp-tolexLo); }
  .end { position: absolute; bottom: -1px; font: 700 8.5px/1 "Helvetica Neue", Helvetica, Arial, sans-serif; letter-spacing: .04em; color: var(--face-ink); }
  .end.l { left: -6px; } .end.r { right: -6px; }
  .col.under .legend { order: 2; margin-top: 4px; }
  .treadle .ctl { width: 100%; height: 100%; border-radius: 8px; border: 6px solid var(--amp-chrome); box-sizing: border-box; display: flex; align-items: flex-end; justify-content: center; padding-bottom: 10px;
    background: repeating-linear-gradient(180deg, var(--amp-plateHi) 0 7px, var(--amp-tolexLo) 7px 11px); box-shadow: inset 0 0 12px #000, 0 2px 4px rgba(0,0,0,.5); }
  .pos { padding: 3px 9px; border-radius: 8px; background: rgba(0,0,0,.8); color: var(--amp-cream); font: 600 10px/1 ui-monospace, Menlo, monospace; font-variant-numeric: tabular-nums; }
</style>
