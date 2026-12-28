<script lang="ts">
  // Library > Levels: measure each preset's output while playing, then even out their Level (not yet tried on a pedal).
  import { onDestroy } from "svelte";
  import { store } from "../lib/store.svelte";
  import { presetList } from "../lib/model";
  import { fmtNumber, t, tn } from "../lib/i18n.svelte";

  const lv = store.levels;
  $effect(() => { void store.tree; lv.sync(); });
  onDestroy(() => lv.stop()); // nobody can see or stop a run once the sheet is closed

  const presets = $derived.by(() => { void store.rev; return store.tree ? presetList(store.tree) : []; });
  let left = $state<string[]>([]); // presets left out
  let reference = $state("");
  const chosen = $derived(presets.map((p) => p.name).filter((n) => !left.includes(n)));
  const rows = $derived(new Map(lv.suggestions(reference).map((s) => [s.name, s])));
  const changes = $derived(chosen.flatMap((n) => { const s = rows.get(n); return s && s.change !== 0 ? [{ name: n, from: s.level, to: s.next }] : []; }));
  const running = $derived(lv.progress !== null);
  const db = (v: number) => `${fmtNumber(v, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} dB`;
  const signed = (v: number) => `${fmtNumber(v, { minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: "exceptZero" })} dB`;
  const toggle = (n: string) => (left = left.includes(n) ? left.filter((x) => x !== n) : [...left, n]);
</script>

<p class="muted small">{t("library.lv.help")}</p>
{#if lv.blocked}<p class="muted small" data-testid="lv-blocked">{lv.blocked}</p>{/if}
{#if lv.error && lv.error !== lv.blocked}<p class="err" role="alert" data-testid="lv-error">{lv.error}</p>{/if}

<div class="bar">
  {#if lv.progress}
    {@const p = lv.progress}
    <span class="grow" role="status" data-testid="lv-progress">{t(p.kind === "measure" ? "library.lv.playing" : "library.lv.writing", { name: p.name, n: p.done + 1, total: p.total })}</span>
    {#if p.kind === "measure"}
      <progress max="1" value={p.heard} aria-label={t("library.lv.heard")}></progress>
      <button type="button" class="pill-btn" data-testid="lv-skip" onclick={() => lv.skip()}>{t("library.lv.skip")}</button>
    {/if}
    <button type="button" class="pill-btn" data-testid="lv-stop" onclick={() => lv.stop()}>{t("library.lv.stop")}</button>
  {:else}
    <button type="button" class="pill-btn" class:primary={!lv.takes.length} disabled={!!lv.blocked || store.busy || !chosen.length} data-testid="lv-measure" onclick={() => lv.measure(chosen)}>{tn("library.lv.measure", chosen.length)}</button>
    <button type="button" class="pill-btn" class:primary={changes.length > 0} disabled={!!lv.blocked || store.busy || !store.editing || !changes.length} title={store.editing ? undefined : t("library.needEditing")} data-testid="lv-apply" onclick={() => lv.write(changes)}>{tn("library.lv.apply", changes.length)}</button>
    {#if lv.written.length}<button type="button" class="pill-btn" disabled={store.busy || !store.editing} data-testid="lv-back" onclick={() => lv.putBack()}>{t("library.lv.putBack")}</button>{/if}
    <span class="grow"></span>
    <button type="button" class="pill-btn" data-testid="lv-all" onclick={() => (left = left.length ? [] : presets.map((p) => p.name))}>{t(left.length ? "library.lv.all" : "library.lv.none")}</button>
  {/if}
</div>
{#if lv.takes.length}
  <label class="ref small">{t("library.lv.matchTo")}
    <select bind:value={reference} disabled={running} data-testid="lv-ref">
      <option value="">{t("library.lv.middle")}</option>
      {#each lv.takes as x (x.name)}<option value={x.name}>{x.name}</option>{/each}
    </select>
  </label>
{/if}

<ul class="rows" data-testid="lv-rows">
  {#each presets as p (p.index)}
    {@const s = rows.get(p.name)}
    <li class:now={lv.progress?.name === p.name} data-testid="lv-row">
      <label><input type="checkbox" checked={!left.includes(p.name)} disabled={running} onchange={() => toggle(p.name)} /> <span class="nm">{p.name}</span></label>
      {#if s}
        <span class="num" data-testid="lv-out">{db(s.out)}</span>
        <span class="num" class:chg={s.change !== 0} data-testid="lv-change">{s.change === 0 ? t("library.lv.fine") : t("library.lv.change", { change: signed(s.change), level: signed(s.next) })}</span>
        {#if s.limited || s.hot || s.uneven}
          <span class="flag small" data-testid="lv-flag">{t(s.uneven ? "library.lv.uneven" : s.limited ? "library.lv.limited" : "library.lv.hot")}</span>
        {/if}
      {/if}
    </li>
  {/each}
</ul>

<style>
  .bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .grow { flex: 1; }
  .muted { color: var(--muted); }
  .small { font-size: 12px; }
  .err { color: var(--color-danger); }
  progress { width: 120px; accent-color: var(--accent); }
  .ref { display: flex; align-items: center; gap: 8px; margin: 10px 0 0; }
  .ref select { max-width: 220px; }
  .rows { list-style: none; margin: 10px 0 0; padding: 0; }
  .rows li { display: grid; grid-template-columns: minmax(0, 1fr) 80px 180px; gap: 2px 10px; align-items: center; min-height: 34px; padding: 2px 6px; border-bottom: 1px solid var(--color-track); }
  .rows li.now { background: var(--color-track); }
  .rows label { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .nm { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .num { font-variant-numeric: tabular-nums; text-align: right; color: var(--muted); }
  .num.chg { color: var(--color-text); }
  .flag { grid-column: 1 / -1; color: var(--color-warning); }
  @media (max-width: 560px) {
    .rows li { grid-template-columns: minmax(0, 1fr) auto; }
    .rows .num:nth-of-type(2) { grid-column: 1 / -1; }
  }
</style>
