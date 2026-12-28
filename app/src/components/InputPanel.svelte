<script lang="ts">
  // The inputs, opened from the chain's IN tile: each channel's gain beside its level after that gain (peak, with a
  // held marker). The unit measures before the gain; the top bar meters show that reading as it is.
  import { onDestroy, onMount } from "svelte";
  import { store } from "../lib/store.svelte";
  import { afterGain, inputChannels } from "../lib/inputs";
  import { barLength, meters, zone } from "../lib/meters.svelte";
  import { hardwareBlock } from "../lib/policy";
  import { settingLabel } from "../lib/settings";
  import { t } from "../lib/i18n.svelte";
  import Param from "./Param.svelte";
  onMount(() => meters.start());
  onDestroy(() => meters.stop());
  const channels = $derived.by(() => { void store.rev; return store.tree ? inputChannels(store.tree) : []; });
  /** Why the gain cannot be changed on this connection, if it cannot. */
  const blocked = $derived(channels[0] ? hardwareBlock(store.source, "value", (channels[0].gain ?? channels[0].pad)!.path) : null);
  const text = (db: number | null) => (db === null ? t("header.meter.none") : db <= -100 ? t("header.meter.silent") : `${db.toFixed(0)} dB`);
  const pct = (db: number | null) => `${Math.round(barLength(db) * 100)}%`;
  const SCALE = [-60, -40, -18, -6, 0];
</script>

{#if blocked}<p class="note" data-testid="input-blocked">{blocked}</p>{/if}
<div class="chans" data-testid="input-panel">
  {#each channels as c (c.n)}
    {@const db = afterGain(meters.levels.inputs[c.n - 1] ?? null, c.gainDb)}
    {@const peak = afterGain(meters.peaks.inputs[c.n - 1] ?? null, c.gainDb)}
    <section class="chan" class:dials={store.controlStyle !== "sliders"} data-testid="input-{c.n}">
      <div class="lvl">
      <div class="head">
        <h3>{t("header.meter.in", { n: c.n })}</h3>
        {#if c.connected !== null}<span class="jack"><i class:on={c.connected} aria-hidden="true"></i>{c.connected ? t("editor.input.plugged") : t("editor.input.unplugged")}</span>{/if}
        <span class="peak"><small>{t("editor.input.after")}</small> <span data-testid="input-peak-{c.n}">{peak === null ? "–" : text(peak)}</span></span>
      </div>
      <div class="meter" data-testid="input-meter-{c.n}" data-zone={db === null ? "none" : zone(peak ?? db)} role="meter" aria-label={t("editor.input.level", { n: c.n })} aria-valuemin="-60" aria-valuemax="0" aria-valuenow={db === null ? undefined : Math.min(0, Math.max(-60, db))} aria-valuetext={text(db)}>
        <i style:width={pct(db)}></i>{#if peak !== null}<b style:left={pct(peak)}></b>{/if}
      </div>
      <div class="scale" aria-hidden="true">{#each SCALE as s (s)}<span style:left={pct(s)}>{s}</span>{/each}</div>
      </div>
      {#if c.gain}<div class="gain"><Param node={c.gain} label={settingLabel(c.gain)} /></div>{/if}
      {#if c.pad}<div class="pad"><Param node={c.pad} label={settingLabel(c.pad)} /></div>{/if}
    </section>
  {/each}
</div>
<p class="note">{t("editor.input.note")}</p>

<style>
  .chans { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 16px; flex: none; }
  .chan { background: var(--color-surface); border-radius: var(--radius-group); padding: 14px 14px 4px; min-width: 0; }
  /* a dial sits beside the level, so both show at the editor's default height; a slider gets its own row below */
  .chan.dials { display: grid; grid-template-columns: auto minmax(0, 1fr); column-gap: 18px; align-items: center; padding-block: 4px; }
  .dials .gain { grid-column: 1; grid-row: 1; max-width: 112px; text-align: center; }
  .dials .lvl { grid-column: 2; grid-row: 1; }
  .dials .pad { grid-column: 1 / -1; }
  .head { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 10px; margin-bottom: 10px; }
  h3 { white-space: nowrap; margin: 0; font-size: 13px; font-weight: 600; }
  .jack { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--muted); }
  .jack i { width: 6px; height: 6px; border-radius: 50%; background: var(--color-track); }
  .jack i.on { background: var(--color-success); }
  .peak { margin-left: auto; font-size: 13px; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .peak small { font-size: 11px; color: var(--muted); }
  .meter { position: relative; height: 12px; border-radius: 6px; background: var(--color-track); overflow: hidden; }
  .meter i { display: block; height: 100%; background: var(--color-success); }
  .meter b { position: absolute; top: 0; width: 2px; margin-left: -2px; height: 100%; background: var(--color-text); }
  .meter[data-zone="hot"] i { background: var(--color-warning); }
  .meter[data-zone="clip"] i { background: var(--color-danger); }
  .meter[data-zone="none"] { opacity: 0.4; }
  .scale { position: relative; height: 14px; margin-top: 4px; font-size: 10px; color: var(--muted); font-variant-numeric: tabular-nums; }
  .scale span { position: absolute; transform: translateX(-50%); }
  .scale span:first-child { transform: none; }
  .scale span:last-child { transform: translateX(-100%); }
  .gain > :global(.prow), .pad > :global(.prow) { padding-inline: 0; }
  .note { margin: 0; font-size: 12px; color: var(--muted); }
</style>
