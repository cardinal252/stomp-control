<script lang="ts">
  // The pedal's Global EQ as a parametric editor: one coloured band per handle, each with its own response under the
  // combined curve. A bell's width is dragged on the graph too. The band's controls are knobs in every control style.
  import { store } from "../lib/store.svelte";
  import { isEditable, formatFloat, type Node } from "../lib/model";
  import EqBandActions from "./EqBandActions.svelte";
  import EqBandMenu from "./EqBandMenu.svelte";
  import { GLOBAL_EQ_BANDS, bandDb, freqAt, freqPos, hasGain, octavesOf, qOf, slopeDb, type GlobalEq } from "../lib/globalEq";
  import PowerSwitch from "./PowerSwitch.svelte";
  import Dial from "./Dial.svelte";
  import Segmented from "./Segmented.svelte";
  import { t } from "../lib/i18n.svelte";
  let { eq }: { eq: GlobalEq } = $props();

  const W = 640, H = 240, PAD = { l: 38, r: 12, t: 14, b: 22 };
  const pw = W - PAD.l - PAD.r, ph = H - PAD.t - PAD.b;
  const first = $derived(eq.bands[0]);
  const gMin = $derived(Number(first.gain?.meta.min ?? -15)), gMax = $derived(Number(first.gain?.meta.max ?? 15));
  const fMin = $derived(Number(first.freq?.meta.min ?? 50)), fMax = $derived(Number(first.freq?.meta.max ?? 20000));
  const x = (f: number) => PAD.l + freqPos(f, 20, 20000) * pw;
  const y = (db: number) => PAD.t + (1 - (db - gMin) / (gMax - gMin)) * ph;

  let sel = $state(0);
  const on = $derived.by(() => { void store.rev; return eq.on ? eq.on.value === "ON" : true; });
  /** Current numbers per band, re-read whenever the tree changes. */
  const vals = $derived.by(() => {
    void store.rev;
    return eq.bands.map((b) => ({
      i: b.index, gain: Number(b.gain?.value ?? 0), freq: Number(b.freq?.value ?? 1000),
      q: Number(b.q?.value ?? 0.7), type: String(b.type?.value ?? "BP"), slope: slopeDb(b.slope?.value),
    }));
  });
  const path = (db: (f: number) => number) => {
    const pts: string[] = [];
    for (let k = 0; k <= 160; k++) {
      const f = freqAt(k / 160, 20, 20000);
      pts.push(`${x(f).toFixed(1)},${y(Math.max(gMin, Math.min(gMax, db(f)))).toFixed(1)}`);
    }
    return "M" + pts.join(" L");
  };
  const response = (v: (typeof vals)[number], f: number) => bandDb(v.type, v.gain, v.freq, v.q, f, v.slope);
  const line = $derived(path((f) => vals.reduce((s, v) => s + response(v, f), 0)));
  const bandLines = $derived(vals.map((v) => path((f) => response(v, f))));
  const close = (d: string) => `${d} L${PAD.l + pw},${y(0)} L${PAD.l},${y(0)} Z`;
  /** Band colours, repeated if a pedal ever has more than four. */
  const COLORS = ["--color-warning", "--color-success", "--color-accent-teal", "--color-accent-purple"];
  const color = (i: number) => `--band: var(${COLORS[i % COLORS.length]})`;
  /** Small response shapes for the filter types (24 x 14). */
  const SHAPES: Record<string, string> = {
    LPS: "M2 3H7C12 3 12 11 17 11H22", LP: "M2 4H12C17 4 18 7 20 12", BP: "M2 11H5C10 11 9 3 12 3S14 11 19 11H22",
    HP: "M4 12C6 7 7 4 12 4H22", HPS: "M2 11H7C12 11 12 3 17 3H22",
  };
  /** The selected bell's two width grips, at its half-gain points but never under the band's own handle. */
  const grips = $derived.by(() => {
    const v = vals[sel];
    if (!v || v.type !== "BP" || !eq.bands[sel].q) return [];
    const half = octavesOf(v.q) / 2;
    return [-1, 1].map((side) => {
      const gx = x(v.freq) + side * Math.max(22, (half / Math.log2(1000)) * pw);
      const cx = Math.min(PAD.l + pw, Math.max(PAD.l, gx));
      return { side, x: cx, y: y(response(v, freqAt((cx - PAD.l) / pw, 20, 20000))) };
    });
  });
  const gridF = [50, 100, 200, 500, 1000, 2000, 5000, 10000];
  const minorF = [20, 30, 40, 60, 70, 80, 90, 300, 400, 600, 700, 800, 900, 3000, 4000, 6000, 7000, 8000, 9000, 20000];
  const gridDb = $derived([gMin, gMin / 2, 0, gMax / 2, gMax]);
  const fmtF = (f: number) => (f >= 1000 ? `${f / 1000}k` : String(f));
  const live = (n?: Node) => !!n && store.editing && isEditable(n);
  const clamp = (n: Node, v: number) => Math.min(Number(n.meta.max), Math.max(Number(n.meta.min), v));
  const handleY = (v: { gain: number; type: string }) => y(hasGain(v.type) ? v.gain : 0);

  function drag(e: PointerEvent, i: number) {
    sel = i;
    const band = eq.bands[i];
    if (!live(band.freq)) return;
    const svg = (e.currentTarget as SVGElement).ownerSVGElement!;
    const el = e.currentTarget as SVGElement;
    el.setPointerCapture(e.pointerId);
    follow(el, (ev) => {
      const r = svg.getBoundingClientRect();
      const px = ((ev.clientX - r.left) / r.width) * W, py = ((ev.clientY - r.top) / r.height) * H;
      const f = freqAt((px - PAD.l) / pw, 20, 20000);
      store.setValue(band.freq!.path, Math.round(clamp(band.freq!, f)));
      if (live(band.gain) && hasGain(vals[i].type)) {
        const db = gMin + (1 - (py - PAD.t) / ph) * (gMax - gMin);
        store.setValue(band.gain!.path, Number(clamp(band.gain!, db).toFixed(1)));
      }
    });
  }
  /** Calls `move` until the pointer is released or cancelled. */
  function follow(el: SVGElement, move: (ev: PointerEvent) => void) {
    const up = () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up); };
    el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
  }
  /** Drag a width grip: outwards widens the bell (lower Q). Relative to the start, so a grip never jumps. */
  function dragWidth(e: PointerEvent, side: number) {
    const q = eq.bands[sel].q;
    if (!q || !live(q)) return;
    const el = e.currentTarget as SVGElement;
    const width = el.ownerSVGElement!.getBoundingClientRect().width;
    const x0 = e.clientX, start = octavesOf(vals[sel].q);
    el.setPointerCapture(e.pointerId);
    follow(el, (ev) => {
      const oct = ((side * (ev.clientX - x0) * W) / width / pw) * Math.log2(1000);
      store.setValue(q.path, Number(clamp(q, qOf(start + 2 * oct)).toFixed(2)));
    });
  }
  function key(e: KeyboardEvent, i: number) {
    const band = eq.bands[i], v = vals[i];
    const step = e.shiftKey ? 5 : 1;
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      if (!live(band.gain) || !hasGain(v.type)) return;
      e.preventDefault();
      store.setValue(band.gain!.path, Number(clamp(band.gain!, v.gain + (e.key === "ArrowUp" ? 0.5 : -0.5) * step).toFixed(1)));
    } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      if (!live(band.freq)) return;
      e.preventDefault();
      const pos = freqPos(v.freq, fMin, fMax) + (e.key === "ArrowRight" ? 0.01 : -0.01) * step;
      store.setValue(band.freq!.path, Math.round(clamp(band.freq!, freqAt(pos, fMin, fMax))));
    }
  }
  let menu = $state<{ x: number; y: number; base: string; index: number } | null>(null);
  /** Right-click (or the Menu key) on a band's handle or tab: select it and offer its two resets. */
  function bandMenu(e: MouseEvent, i: number) {
    e.preventDefault();
    sel = i;
    const r = (e.currentTarget as Element).getBoundingClientRect();
    const keyboard = e.clientX === 0 && e.clientY === 0;
    menu = { x: Math.min(keyboard ? r.left + r.width / 2 : e.clientX, window.innerWidth - 220), y: Math.min(keyboard ? r.bottom : e.clientY, window.innerHeight - 120), base: GLOBAL_EQ_BANDS, index: i };
  }
  const flatten = () => {
    if (!store.requireEditing("flatten the Global EQ")) return;
    for (const b of eq.bands) if (b.gain) store.setValue(b.gain.path, typeof b.gain.meta.def === "number" ? b.gain.meta.def : 0);
  };
  /** A node's value, re-read whenever the tree changes (a node object is not reactive by itself). */
  const current = (n: Node) => { void store.rev; return n.value; };
  const cur = $derived(eq.bands[sel] ?? eq.bands[0]);
  /** A low or high pass has a slope and no gain; every other type has a gain and no slope. */
  const curType = $derived.by(() => { void store.rev; return cur.type?.value; });
  const shown = $derived([hasGain(curType) ? cur.gain : cur.slope, cur.freq, cur.q, cur.type].filter((n): n is Node => !!n));
  const summary = (i: number) => { const v = vals[i]; const b = eq.bands[i]; const freq = b.freq ? formatFloat(b.freq) : ""; return hasGain(v.type) && b.gain ? t("editor.eq.bandSummaryGain", { n: i + 1, freq, gain: formatFloat(b.gain) }) : t("editor.eq.bandSummary", { n: i + 1, freq }); };
</script>

{#snippet shape(type: string)}
  <svg class="shape" viewBox="0 0 24 14" aria-hidden="true"><path d={SHAPES[type] ?? SHAPES.BP} /></svg>
{/snippet}

<section class="geq" data-testid="global-eq" aria-label="Global EQ">
  <div class="head">
    <h3>Global EQ</h3>
    <span class="grow"></span>
    {#if eq.on}<PowerSwitch path={eq.base} {on} name="Global EQ" />{/if}
  </div>
  <div class="card" class:off={!on}>
    <div class="bar">
      <span class="ttl">Parametric EQ</span>
      <button type="button" class="pill-btn" data-testid="geq-flatten" onclick={flatten}>{t("editor.eq.flatten")}</button>
    </div>
    <svg class="graph" viewBox="0 0 {W} {H}" role="group" aria-label={t("editor.eq.curve")} data-testid="geq-graph">
      {#each gridDb as d (d)}
        <line class="grid" class:zero={d === 0} x1={PAD.l} x2={PAD.l + pw} y1={y(d)} y2={y(d)} />
        <text class="ax" x={PAD.l - 6} y={y(d) + 3} text-anchor="end">{d > 0 ? "+" : ""}{Number.isInteger(d) ? d : d.toFixed(1)}</text>
      {/each}
      {#each minorF as f (f)}<line class="grid minor" x1={x(f)} x2={x(f)} y1={PAD.t} y2={PAD.t + ph} />{/each}
      {#each gridF as f (f)}
        <line class="grid" x1={x(f)} x2={x(f)} y1={PAD.t} y2={PAD.t + ph} />
        <text class="ax" x={x(f)} y={H - 6} text-anchor="middle">{fmtF(f)}</text>
      {/each}
      {#each vals as v (v.i)}
        <g style={color(v.i)} class="band" class:sel={sel === v.i} data-testid="geq-band-curve"><path class="area" d={close(bandLines[v.i])} /><path class="own" d={bandLines[v.i]} /></g>
      {/each}
      <path class="curve" d={line} data-testid="geq-curve" />
      <!-- Pointer only: the Q knob below is the keyboard and screen-reader route. -->
      {#each grips as g (g.side)}
        <g class="grip" class:locked={!live(eq.bands[sel].q)} style={color(sel)} transform="translate({g.x} {g.y})" aria-hidden="true" data-testid="geq-width" onpointerdown={(e) => dragWidth(e, g.side)}>
          <circle r="13" class="hit" /><rect x="-2.5" y="-8" width="5" height="16" rx="2.5" />
        </g>
      {/each}
      {#each vals as v (v.i)}
        <g class="handle" style={color(v.i)} class:sel={sel === v.i} transform="translate({x(v.freq)} {handleY(v)})" role="slider" tabindex="0"
          aria-label={t("editor.eq.band", { n: v.i + 1 })} aria-valuetext={summary(v.i)} aria-valuemin={gMin} aria-valuemax={gMax} aria-valuenow={v.gain}
          data-testid="geq-handle" onpointerdown={(e) => drag(e, v.i)} onfocus={() => (sel = v.i)} onkeydown={(e) => key(e, v.i)} oncontextmenu={(e) => bandMenu(e, v.i)}>
          <circle r="18" class="hit" /><circle r="9" class="dot" /><text y="3.5" text-anchor="middle">{v.i + 1}</text>
        </g>
      {/each}
    </svg>
    <div class="tabs" role="tablist" aria-label={t("editor.eq.bandTabs")}>
      {#each eq.bands as b (b.index)}
        {@const v = vals[b.index]}
        <button type="button" role="tab" class="tab" style={color(b.index)} aria-selected={sel === b.index} aria-label={summary(b.index)} data-testid="geq-band" onclick={() => (sel = b.index)} oncontextmenu={(e) => bandMenu(e, b.index)}>
          <span class="num">{b.index + 1}</span>
          {@render shape(v.type)}
          <span class="read">
            {#if b.freq}<span>{formatFloat(b.freq)}</span>{/if}
            <span class="dim">{hasGain(v.type) && b.gain ? formatFloat(b.gain) : v.type}</span>
          </span>
        </button>
      {/each}
    </div>
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="ctrls" style={color(cur.index)} data-testid="geq-controls" oncontextmenu={(e) => bandMenu(e, cur.index)}>
      {#each shown as n (n.path)}
        {#if n.name.startsWith("slope_")}
          <div class="cell slope" data-testid="param" data-path={n.path}>
            <span class="lbl">{t("editor.eq.slope")}</span>
            <Segmented options={n.meta.options ?? []} value={current(n)} label={n.desc} disabled={!live(n)} text={(o) => String(slopeDb(o))} onpick={(o) => store.setValue(n.path, o)} />
          </div>
        {:else if n.type === "enum"}
          <div class="cell types" role="group" aria-label={n.desc} data-testid="param" data-path={n.path}>
            {#each n.meta.options ?? [] as o (o)}
              <button type="button" class="type" aria-pressed={current(n) === o} disabled={!live(n)} data-testid="geq-type" onclick={() => store.setValue(n.path, o)}>{@render shape(o)}<span>{o}</span></button>
            {/each}
          </div>
        {:else}<div class="cell" data-testid="param" data-path={n.path}><Dial node={n} /></div>{/if}
      {/each}
    </div>
    <div class="resets"><EqBandActions base={GLOBAL_EQ_BANDS} index={cur.index} /></div>
  </div>
</section>
<EqBandMenu bind:menu />

<style>
  .geq { margin-bottom: 20px; break-inside: avoid; }
  .head { display: flex; align-items: center; gap: 12px; margin: 0 0 6px 14px; }
  h3 { margin: 0; font-size: 11px; font-weight: 600; color: var(--muted); }
  .grow { flex: 1; }
  .card { background: var(--color-surface); border-radius: var(--radius-group); padding: 12px 14px 8px; }
  .card.off .graph, .card.off .tabs, .card.off .ctrls { opacity: .45; }
  .bar { display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px; }
  .ttl { font-weight: 600; }
  .pill-btn { color: var(--color-accent); min-height: 32px; }
  .graph { width: 100%; height: auto; display: block; touch-action: none; user-select: none; }
  .grid { stroke: var(--color-separator); stroke-width: 1; }
  .grid.minor { opacity: .4; }
  .grid.zero { stroke: var(--color-text-tertiary); }
  .ax { fill: var(--color-text-tertiary); font-size: 10px; }
  .curve { fill: none; stroke: var(--color-text); stroke-width: 2.5; stroke-linejoin: round; pointer-events: none; }
  .band { pointer-events: none; }
  .own { fill: none; stroke: var(--band); stroke-width: 1.25; opacity: .5; }
  .area { fill: var(--band); opacity: .07; stroke: none; }
  .band.sel .own { stroke-width: 1.75; opacity: 1; }
  .band.sel .area { opacity: .26; }
  .grip { cursor: ew-resize; }
  .grip.locked { cursor: default; opacity: .5; }
  .grip .hit { fill: transparent; }
  .grip rect { fill: var(--band); stroke: var(--color-surface); stroke-width: 1; }
  .handle { cursor: grab; outline: none; }
  .handle .hit { fill: transparent; }
  .handle .dot { fill: var(--color-surface); stroke: var(--band); stroke-width: 2; }
  .handle text { fill: var(--color-text); font-size: 11px; font-weight: 600; pointer-events: none; }
  .handle.sel .dot, .handle:focus-visible .dot { fill: var(--band); }
  .handle.sel text, .handle:focus-visible text { fill: var(--color-black); }
  .shape { width: 24px; height: 14px; flex: none; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
  .tabs { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 8px; margin: 8px 0; }
  .tab { display: flex; align-items: center; justify-content: center; gap: 10px; min-width: 0; min-height: 52px; padding: 6px; border: 1.5px solid transparent; border-radius: var(--radius-control); background: var(--fill); color: inherit; font: inherit; }
  .tab .shape { color: var(--band); }
  .tab[aria-selected="true"] { border-color: var(--band); background: color-mix(in srgb, var(--band) 16%, transparent); }
  .num { width: 20px; height: 20px; flex: none; display: grid; place-items: center; border-radius: 50%; background: var(--band); color: var(--color-black); font-size: 11px; font-weight: 700; }
  .read { display: flex; flex-direction: column; align-items: flex-start; min-width: 0; font-size: 12px; font-weight: 600; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .read .dim { color: var(--muted); font-weight: 400; }
  .slope { display: flex; flex-direction: column; justify-content: center; gap: 3px; padding: 2px 14px; }
  .slope { align-self: center; }
  .slope :global(.seg) { flex: none; }
  .slope :global(.seg button) { min-height: 30px; }
  .slope .lbl { font-size: 11px; color: var(--muted); }
  .resets { display: flex; justify-content: center; margin: 4px 0 2px; }
  .ctrls { --color-accent: var(--band); display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)) minmax(280px, 2fr); align-items: center; }
  .types { display: flex; gap: 4px; }
  .type { flex: 1; min-width: 0; min-height: 52px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 5px; border: 1.5px solid transparent; border-radius: var(--radius-control); background: var(--fill); color: var(--muted); font-size: 11px; }
  .type[aria-pressed="true"] { border-color: var(--band); color: var(--color-text); font-weight: 600; }
  .type[aria-pressed="true"] .shape { color: var(--band); }
  @media (max-width: 899px) {
    .ctrls { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .types { grid-column: 1 / -1; }
    .slope { padding: 2px 4px; }
    .tab { flex-wrap: wrap; gap: 4px 6px; }
    .read { flex: 0 0 100%; align-items: center; font-size: 11px; }
  }
</style>
