<script lang="ts">
  import { store, TRANSPORT_LOOK_MS } from "../lib/store.svelte";
  import { viewport } from "../lib/viewport.svelte";
  import { formatFloat } from "../lib/model";
  import { availableSources } from "../lib/api";
  import { transportInfo, type TransportState } from "../lib/transports";
  import type { MessageKey } from "../lib/i18n.svelte";
  import { onMount } from "svelte";
  import { t } from "../lib/i18n.svelte";
  import { loadBarSmall, saveBarSmall } from "../lib/prefs";
  import { swipe, type SwipeDirection } from "../lib/swipe";
  import Slider from "./Slider.svelte";
  import ValueEdit from "./ValueEdit.svelte";
  import EditToggle from "./EditToggle.svelte";
  const volume = $derived(store.tree?.get("root\\app\\output\\vol"));
  const level = $derived(store.tree?.get("root\\app\\output\\pst\\level"));
  const gtempo = $derived(store.tree?.get("root\\app\\output\\tempo_bpm"));
  const ptempo = $derived(store.tree?.get("root\\app\\output\\pst\\tmp"));
  const fmt = (n: typeof volume) => { void store.rev; return n ? formatFloat(n) : "–"; };
  const bpm = (n: typeof volume) => { void store.rev; return n ? `${Number(n.value).toFixed(1)} BPM` : "–"; };
  /** Roomy screens (1360px and up) show the master controls in the title bar; here only preset-scoped ones remain. */
  const stateWord = (s: TransportState) => t(`chrome.transport.state.${s}` as MessageKey);
  const infos = $derived(transportInfo(store.source, store.supportedSources, store.looked));
  // Look for the other transports now and again every so often; nothing switches unless one is clicked. Each look
  // listens on the network (and over Bluetooth) for a few seconds, so it is slow and skipped while the window is hidden.
  onMount(() => {
    void availableSources().then((s) => { store.supportedSources = s; });
    void store.refreshTransports();
    const timer = setInterval(() => { if (!document.hidden) void store.refreshTransports(); }, TRANSPORT_LOOK_MS);
    // Coming back to the window: look at once if the last look is stale.
    const back = () => { if (!document.hidden && Date.now() - store.lastLookAt > TRANSPORT_LOOK_MS) void store.refreshTransports(); };
    document.addEventListener("visibilitychange", back);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", back); };
  });
  let volumeEntry: ValueEdit | undefined = $state();
  let levelEntry: ValueEdit | undefined = $state();
  const compact = $derived(!viewport.roomy);
  // Small screens can shrink the bar to one row: tempo and Tap, the connection in use, Tuner and the lock.
  const canShrink = $derived(compact && (viewport.narrow || viewport.short));
  let small = $state(loadBarSmall());
  // On a phone the bar shrinks by itself while a block is being edited, and always when the phone is on its side. It can
  // still be opened there, but only until that ends: the remembered choice is for the plain chain.
  const auto = $derived(viewport.short || (viewport.phone && store.selected !== null));
  let opened = $state(false);
  $effect(() => { if (!auto) opened = false; });
  const shrunk = $derived(canShrink && (auto ? !opened : small));
  function toggleSize() {
    if (auto) { opened = !opened; return; }
    small = !small;
    saveBarSmall(small);
  }
  /** A swipe up on the bar opens it (the volume and level sliders); a swipe down folds it away. */
  function swiped(d: SwipeDirection) { if (canShrink && ((d === "up" && shrunk) || (d === "down" && !shrunk))) toggleSize(); }
</script>

<footer use:swipe={{ onswipe: swiped }} data-testid="bottom-bar" class:shrunk class:can-shrink={canShrink}>
  {#if compact && volume && !shrunk}
    <div class="lvl"><span class="lbl">{t("chrome.bar.globalVolume")}</span><div class="ctl"><Slider node={volume} tone="neutral" onhold={() => volumeEntry?.begin()} /></div><span class="val"><ValueEdit bind:this={volumeEntry} node={volume} label={t("chrome.bar.globalVolume")} testid="global-volume" text={fmt(volume)} /></span></div>
  {/if}
  {#if level && !shrunk}
    <div class="lvl"><span class="lbl">{t("chrome.bar.presetLevel")}</span><div class="ctl"><Slider node={level} tone="neutral" onhold={() => levelEntry?.begin()} /></div><span class="val"><ValueEdit bind:this={levelEntry} node={level} label={t("chrome.bar.presetLevel")} testid="preset-level" text={fmt(level)} /></span></div>
  {/if}
  {#if compact && gtempo}
    <div class="tempo"><span class="lbl">{t("chrome.bar.tempo")}</span><span class="val t"><ValueEdit node={gtempo} label={t("chrome.bar.globalTempo")} testid="tempo" text={bpm(gtempo)} /></span><button type="button" class="pill-btn" data-testid="tap" onclick={() => store.tapTempo()}>{t("chrome.bar.tap")}</button></div>
  {:else if !compact && ptempo}
    <div class="tempo"><span class="lbl">{t("chrome.bar.presetTempo")}</span><span class="val t"><ValueEdit node={ptempo} label={t("chrome.bar.presetTempo")} testid="tempo" text={bpm(ptempo)} /></span></div>
  {/if}
  <span class="grow"></span>
  {#if store.source}
    <div class="src" class:sim={store.source === "sim"} role="group" aria-label={t("chrome.bar.connection")} data-testid="conn-icon" data-source={store.source}>
      {#each shrunk ? infos.filter((i) => i.state === "active") : infos as tr (tr.id)}
        <button type="button" class="tr {tr.state}" data-testid={`transport-${tr.id}`} data-state={tr.state}
          aria-pressed={tr.state === "active"} aria-busy={store.switching === tr.id}
          aria-disabled={tr.state === "unsupported" || tr.state === "unavailable" || undefined}
          disabled={store.source === "sim" || tr.state === "active" || tr.state === "unsupported" || tr.state === "unavailable" || store.switching !== null}
          title={t("chrome.bar.transportTip", { label: tr.label, state: stateWord(tr.state), detail: tr.detail })} aria-label={t("chrome.bar.transportTip", { label: tr.label, state: stateWord(tr.state), detail: tr.detail })}
          onclick={() => store.switchTo(tr.id)}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            {#if tr.id === "usb"}
              <circle cx="6" cy="14" r="2.5" /><path d="M8.5 14H20" /><path d="M10 14l3-6h4" /><path d="M13 14l3 5h3" /><path d="M17 6.5v3" /><rect x="19" y="17" width="3" height="3" />
            {:else if tr.id === "ble"}
              <path d="M7 7l10 10-5 4V3l5 4L7 17" />
            {:else}
              <path d="M2 9a15 15 0 0 1 20 0" /><path d="M5.5 12.5a10 10 0 0 1 13 0" /><path d="M9 16a5 5 0 0 1 6 0" /><path d="M12 19.5h.01" />
            {/if}
          </svg>
        </button>
      {/each}
      {#if store.source === "sim"}<span class="demo" title={t("chrome.bar.demoTip")}>{t("chrome.bar.demo")}</span>{/if}
    </div>
  {/if}
  <div class="lock"><button type="button" class="tuner" data-testid="tuner" aria-label={t("chrome.bar.tuner")} title={t("chrome.bar.tuner")} onclick={() => store.openTuner()}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3v7a4 4 0 0 0 8 0V3" /><path d="M12 14v7" /></svg></button><EditToggle />
    {#if canShrink}
      <button type="button" class="size" data-testid="bar-size" aria-expanded={!shrunk} aria-label={t(shrunk ? "chrome.bar.expand" : "chrome.bar.shrink")} title={t(shrunk ? "chrome.bar.expand" : "chrome.bar.shrink")} onclick={toggleSize}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={shrunk ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6"} /></svg>
      </button>
    {/if}
  </div>
</footer>

<style>
  footer { flex: none; min-height: var(--size-footer); display: flex; align-items: center; gap: 28px; padding: 0 28px; background: var(--color-toolbar); border-top: 1px solid var(--hairline); }
  .lvl { display: flex; align-items: center; gap: 12px; flex: 0 1 340px; min-width: 0; }
  .grow { flex: 1; }
  .lock { margin-left: auto; display: flex; align-items: center; gap: 8px; }
  .src { display: inline-flex; align-items: center; gap: 4px; color: var(--muted); }
  .tr { display: inline-flex; align-items: center; justify-content: center; min-width: 36px; min-height: 36px; padding: 0 8px; border-radius: 99px; border: 1px solid transparent; color: var(--muted); font-size: 12px; white-space: nowrap; }
  /* the connection in use is a solid green disc; the others are outlines */
  .tr.active { background: var(--color-success); color: var(--color-white); border-color: var(--color-success); }
  .tr.available { color: var(--color-accent); border-color: var(--color-accent); }
  .tr.unknown { border-style: dashed; border-color: var(--hairline); }
  .tr.unavailable, .tr.unsupported { opacity: 0.55; text-decoration: line-through; text-decoration-thickness: 1px; }
  .tr:disabled { cursor: default; }
  /* Same size and look as the edit lock beside it */
  .tuner, .size { width: var(--size-touch); height: var(--size-touch); display: grid; place-items: center; border: 0; border-radius: var(--radius-control); background: transparent; color: var(--color-text-secondary); cursor: pointer; }
  .tr[aria-busy="true"] { opacity: 1; }
  .demo { font-size: 12px; padding: 2px 8px; border-radius: 99px; background: var(--fill); }
  .lbl { color: var(--muted); white-space: nowrap; }
  .ctl { flex: 1; min-width: 0; }
  .val { width: 56px; text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .tempo { display: flex; align-items: center; gap: 10px; }
  .val.t { width: auto; }
  /* Mid widths (iPad, smaller windows), up to where the global volume moves to the title bar (`viewport.roomy`): each slider's label sits above it so the pair fits beside the tempo and connection controls in one row at 1024 px; narrower than that the bar wraps rather than squeezing the sliders. */
  @media (min-width: 900px) and (max-width: 1359px) {
    footer { gap: 0 12px; padding: 2px 12px; flex-wrap: wrap; }
    .lvl { flex: 1 1 150px; min-width: 150px; flex-wrap: wrap; align-items: center; gap: 0 8px; }
    .lvl .lbl { flex: 1 0 100%; font-size: 11px; line-height: 12px; }
    .val { width: 48px; }
    .grow { display: none; }
  }
  @media (max-width: 899px) {
    footer { flex-direction: column; align-items: stretch; gap: 0; padding: 6px 16px; }
    .lvl { flex: none; }
    .grow { display: none; }
    .lock { align-self: flex-end; }
    .tempo { min-height: 36px; }
  }
  /* iPhone portrait: sliders keep a row each; tempo, connection icon and Tuner / lock share the last row */
  @media (max-width: 599px) {
    footer { flex-direction: row; flex-wrap: wrap; align-items: center; gap: 0 12px; padding: 4px 16px; padding-bottom: max(4px, env(safe-area-inset-bottom)); }
    .lvl { flex: 1 0 100%; gap: 8px; }
    .lvl .lbl { width: 92px; }
    .val { width: 64px; }
    .tempo { gap: 8px; min-height: 44px; }
    /* The value already says BPM: dropping the word "Tempo" and tightening the icons keeps tempo, the connection
       icons, Tuner and the lock on the last row instead of wrapping onto a fourth one. */
    .tempo > .lbl { display: none; }
    footer { gap: 0 8px; }
    .src { gap: 2px; }
    .tr { min-width: 32px; padding: 0 4px; }
    .lock { gap: 4px; }
    /* The demo cannot switch connection (every icon is disabled): the Demo pill alone says what is connected. */
    .src.sim .tr { display: none; }
  }
  @media (max-width: 389px) {
    .tr { min-width: 30px; padding: 0 3px; }
  }
  /* The last row has no room for one more button on a phone, so the full bar keeps it beside the first slider. */
  @media (max-width: 599px) {
    footer { position: relative; }
    footer.can-shrink:not(.shrunk) .size { position: absolute; top: 4px; right: 8px; }
    footer.can-shrink:not(.shrunk) .lvl:first-child { padding-right: 36px; }
  }
  /* Shrunk: one row at every small size. */
  footer.shrunk { flex-flow: row nowrap; align-items: center; gap: 0 8px; min-height: 0; padding: 0 16px; padding-bottom: env(safe-area-inset-bottom); }
  footer.shrunk .tempo { min-height: 44px; }
  footer.shrunk .tempo > .lbl { display: none; }
  footer.shrunk .lock { align-self: center; gap: 4px; }
  /* Phone on its side: opened, the two sliders share a row above the rest. */
  @media (max-height: 500px) {
    footer, footer.shrunk { padding: 0 max(16px, var(--safe-right)) env(safe-area-inset-bottom) max(16px, var(--safe-left)); }
    footer:not(.shrunk) { flex-flow: row wrap; align-items: center; gap: 0 20px; }
    footer:not(.shrunk) .lvl { flex: 1 1 40%; flex-wrap: nowrap; min-width: 0; }
    footer:not(.shrunk) .lvl .lbl { flex: none; font-size: 12px; }
    footer:not(.shrunk) .lock { align-self: center; }
  }
</style>
